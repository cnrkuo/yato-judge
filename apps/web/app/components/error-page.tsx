import { Fragment, useState } from 'react';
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
import catNoStatus from './http-cats/no-status.jpg';

interface Page {
  title: () => string;
  /** What to do next. A refusal shows the server's own reason instead. */
  detail: () => string;
  /** Whether loading the page again can help. */
  reload?: boolean;
  /** This site's copy of the http.cat picture; without one it comes from http.cat (http-cats/LICENSE). */
  cat?: string;
}

const UNAVAILABLE: Page = { title: m.error_page_unavailable, detail: m.error_page_unavailable_detail, reload: true };

/** The pages by HTTP status: from the API, React Router, or a proxy in front of the site. */
const PAGES: Record<number, Page> = {
  400: { title: m.error_page_invalid, detail: m.error_page_invalid_detail },
  403: { title: m.error_page_forbidden, detail: m.error_page_forbidden_detail, cat: cat403 },
  404: { title: m.error_page_not_found, detail: m.error_page_not_found_detail, cat: cat404 },
  409: { title: m.error_page_conflict, detail: m.error_page_conflict_detail, reload: true, cat: cat409 },
  413: { title: m.error_page_too_large, detail: m.error_page_too_large_detail, reload: true, cat: cat413 },
  429: { title: m.error_page_too_many, detail: m.error_page_too_many_detail, reload: true, cat: cat429 },
  500: { title: m.error_page_server, detail: m.error_page_server_detail, reload: true, cat: cat500 },
  // A copy would come from the very server that does not answer.
  502: UNAVAILABLE,
  503: UNAVAILABLE,
  504: UNAVAILABLE,
};

const NO_STATUS: Page = { title: m.error_page_title, detail: m.error_page_detail, reload: true, cat: catNoStatus };

/** How Chrome, Firefox and Safari word that a request got no answer, or only part of one. */
const NO_ANSWER = /^(failed to fetch|network ?error|load failed)/i;

/** The status whose page `error` gets, or undefined for one that came without a status. */
function statusOf(error: unknown): number | undefined {
  if (isRouteErrorResponse(error)) {
    // A status without a page means what the first of its class means (RFC 9110, section 15).
    return error.status in PAGES ? error.status : error.status < 500 ? 400 : 500;
  }
  if (!(error instanceof Error)) return undefined;
  // All that React Router tells the browser about an error on the server.
  if (error.message === 'Unexpected Server Error') return 500;
  return NO_ANSWER.test(error.message) ? 503 : undefined;
}

function pageOf(error: unknown): Page {
  const status = statusOf(error);
  return (status && PAGES[status]) || NO_STATUS;
}

export function errorTitle(error: unknown): string {
  return pageOf(error).title();
}

/** What the server said about the error, if it is meant for the reader. */
function reasonOf(error: unknown): string | undefined {
  if (!isRouteErrorResponse(error)) {
    return import.meta.env.DEV && error instanceof Error ? error.message : undefined;
  }
  // "Problem not found" only repeats the title, and a failing server's words are not for its visitors.
  if (typeof error.data !== 'string' || error.status === 404 || error.status >= 500) return undefined;
  // React Router's own words are in English for developers, and a proxy answers with a page of its own.
  return /^(Error: |\s*<)/.test(error.data) ? undefined : error.data;
}

/** What the root and every page show instead of themselves after an error. */
export function ErrorPage({ error }: { error: unknown }) {
  const { title, detail, reload, cat } = pageOf(error);
  const status = statusOf(error);
  const { pathname, search } = useLocation();
  return (
    <div className={shell.errorPage}>
      <div className={shell.errorText}>
        <h1 className={css.pageTitle}>{title()}</h1>
        <p className={css.muted}>{reasonOf(error) || detail()}</p>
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
      {/* A new picture for the next error, even if this one did not load. */}
      <Picture key={status} status={status} copy={cat} />
    </div>
  );
}

/** Whom to credit for the pictures, and where. */
const AUTHOR = { name: 'Tomomi Imura', href: 'https://www.flickr.com/photos/girliemac/' };
const LICENCE = { name: 'CC BY 2.0', href: 'https://creativecommons.org/licenses/by/2.0/' };
const SOURCE = { name: 'http.cat', href: 'https://http.cat' };

/** The http.cat picture for a status, or nothing when it does not load. */
function Picture({ status, copy }: { status: number | undefined; copy: string | undefined }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  const credit = (copy ? [AUTHOR, LICENCE, SOURCE] : [AUTHOR, SOURCE]).map(({ name, href }, index) => (
    <Fragment key={name}>
      {index > 0 && ' / '}
      <a href={href} target="_blank" rel="noreferrer noopener">
        {name}
      </a>
    </Fragment>
  ));
  return (
    <figure className={shell.errorPicture}>
      <img
        // It may have failed before React was there to hear of it.
        ref={(image) => {
          if (image?.complete && image.naturalWidth === 0) setFailed(true);
        }}
        onError={() => setFailed(true)}
        className={shell.errorImage}
        src={copy ?? `https://http.cat/${status}.jpg`}
        alt={status ? m.error_page_picture({ status }) : ''}
        width={750}
        height={600}
        referrerPolicy="no-referrer"
      />
      <figcaption className={shell.errorCredit}>{rich((inputs) => m.error_page_photo(inputs), { credit })}</figcaption>
    </figure>
  );
}
