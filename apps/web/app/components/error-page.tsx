import { Fragment } from 'react';
import { isRouteErrorResponse, useLocation } from 'react-router';
import { rich } from '~/lib/rich';
import { m } from '~/paraglide/messages';
import { ButtonLink, Cluster, css } from '~/ui';
import { shell } from '~/ui/classes';
import cat403 from './http-cats/403.jpg';
import cat404 from './http-cats/404.jpg';
import cat409 from './http-cats/409.jpg';
import cat413 from './http-cats/413.jpg';
import cat429 from './http-cats/429.jpg';
import cat500 from './http-cats/500.jpg';
import catOther from './http-cats/other.jpg';

interface Page {
  title: () => string;
  /** What to do next. A refusal shows the server's own reason instead. */
  detail: () => string;
  /** Whether loading the page again can help. */
  reload?: boolean;
  /** This site's copy of the http.cat picture (http-cats/LICENSE). */
  cat?: string;
}

/** The pages by HTTP status. The server answers any other error with problem details (lib/problem-details.server.ts). */
const PAGES: Record<number, Page> = {
  403: { title: m.error_page_forbidden, detail: m.error_page_forbidden_detail, cat: cat403 },
  404: { title: m.error_page_not_found, detail: m.error_page_not_found_detail, cat: cat404 },
  409: { title: m.error_page_conflict, detail: m.error_page_conflict_detail, reload: true, cat: cat409 },
  413: { title: m.error_page_too_large, detail: m.error_page_too_large_detail, reload: true, cat: cat413 },
  429: { title: m.error_page_too_many, detail: m.error_page_too_many_detail, reload: true, cat: cat429 },
  500: { title: m.error_page_server, detail: m.error_page_server_detail, reload: true, cat: cat500 },
};

export const hasErrorPage = (status: number) => status in PAGES;

/** Without a picture, which would come from the very server that does not answer. */
const UNAVAILABLE: Page = { title: m.error_page_unavailable, detail: m.error_page_unavailable_detail, reload: true };

/** For the rest, which only the browser shows: an error in a script, or another status after a click inside the site. */
const OTHER: Page = { title: m.error_page_title, detail: m.error_page_detail, reload: true, cat: catOther };

/** How Chrome, Firefox and Safari word that a request got no answer, or only part of one. */
const NO_ANSWER = /^(failed to fetch|network ?error|load failed)/i;

/** The HTTP status of an error, or 0 for one that came without. */
function statusOf(error: unknown): number {
  if (isRouteErrorResponse(error)) return error.status;
  if (!(error instanceof Error)) return 0;
  // All that React Router tells the browser about an error on the server.
  if (error.message === 'Unexpected Server Error') return 500;
  return NO_ANSWER.test(error.message) ? 503 : 0;
}

/** 502 to 504 come from a proxy in front of the site. */
const pageOf = (status: number) => PAGES[status] ?? (status >= 502 && status <= 504 ? UNAVAILABLE : OTHER);

export function errorTitle(error: unknown): string {
  return pageOf(statusOf(error)).title();
}

/** What the server said about the error, if it is meant for the reader. */
export function reasonOf(error: unknown): string | undefined {
  if (!isRouteErrorResponse(error)) {
    return import.meta.env.DEV && error instanceof Error ? error.message : undefined;
  }
  // "Problem not found" only repeats the title, and a failing server's words are not for its visitors.
  if (typeof error.data !== 'string' || error.status === 404 || error.status >= 500) return undefined;
  // Not a blank, nor React Router's words for developers, nor a page or JSON from a proxy.
  return /^(Error: |\s*([<{]|$))/.test(error.data) ? undefined : error.data;
}

/** What the root and every page show instead of themselves after an error. */
export function ErrorPage({ error }: { error: unknown }) {
  const status = statusOf(error);
  const { title, detail, reload, cat } = pageOf(status);
  const { pathname, search } = useLocation();
  return (
    <div className={shell.errorPage}>
      <div className={shell.errorText}>
        <h1 className={css.pageTitle}>{title()}</h1>
        <p className={css.muted}>{reasonOf(error) ?? detail()}</p>
        {/* The browser loads these pages itself, which leaves the error behind. */}
        <Cluster>
          {reload && (
            <ButtonLink variant="primary" to={{ pathname, search }} reloadDocument>
              {m.error_page_reload()}
            </ButtonLink>
          )}
          <ButtonLink variant={reload ? 'secondary' : 'primary'} to="/" reloadDocument>
            {m.error_page_home()}
          </ButtonLink>
        </Cluster>
      </div>
      {cat && <Picture src={cat} alt={hasErrorPage(status) ? m.error_page_picture({ status }) : ''} />}
    </div>
  );
}

/** Whom to credit for the pictures, and where. */
const CREDIT = [
  { name: 'Tomomi Imura', href: 'https://www.flickr.com/photos/girliemac/' },
  { name: 'CC BY 2.0', href: 'https://creativecommons.org/licenses/by/2.0/' },
  { name: 'http.cat', href: 'https://http.cat' },
];

function Picture({ src, alt }: { src: string; alt: string }) {
  const credit = CREDIT.map(({ name, href }, index) => (
    <Fragment key={name}>
      {index > 0 && ' / '}
      <a href={href} target="_blank" rel="noreferrer noopener">
        {name}
      </a>
    </Fragment>
  ));
  return (
    <figure className={shell.errorPicture}>
      <img className={shell.errorImage} src={src} alt={alt} width={750} height={600} />
      <figcaption className={shell.errorCredit}>{rich((inputs) => m.error_page_photo(inputs), { credit })}</figcaption>
    </figure>
  );
}
