import { type DehydratedState, HydrationBoundary, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserLevel } from '@yato/contract';
import { type ReactNode, useState } from 'react';
import {
  data,
  Form,
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  NavLink,
  Outlet,
  Scripts,
  ScrollRestoration,
  useMatches,
  useRouteLoaderData,
} from 'react-router';
import type { Route } from './+types/root';
import { api, as } from './lib/api.server';
import { BUILD } from './lib/build-info.server';
import { currentNonce } from './lib/csp.server';
// In the browser: keep the language the server rendered, on every page.
import './lib/locale';
import { useUserLocale } from './lib/locale.server';
import { userPath } from './lib/params';
import { rich } from './lib/rich';
import { SITE_NAME, SITE_TIMEZONE } from './lib/site.server';
import { AUTO_THEME_SCRIPT, initialPalette } from './lib/theme';
import { formatOffset } from './lib/time';
import { m } from './paraglide/messages';
import { getLocale } from './paraglide/runtime';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/400-italic.css';
import '@fontsource/jetbrains-mono/600.css';
import 'bootstrap/dist/css/bootstrap.min.css';
import './styles/app.css';
import { Button, ButtonLink, css } from './ui';
import { shell } from './ui/classes';
import { TooltipProvider } from './ui/overlays';

export async function loader({ request }: Route.LoaderArgs) {
  const user = await api.auth.me(undefined, await as(request));
  // The user's stored choice corrects the request, and the cookie mirrors it.
  // biome-ignore lint/correctness/useHookAtTopLevel: not a React hook: it resolves this request's locale.
  const setCookie = useUserLocale(request, user?.locale ?? 'auto');
  const headers = new Headers();
  if (setCookie) headers.append('Set-Cookie', setCookie);
  return data(
    {
      user,
      theme: user?.theme ?? 'auto',
      // The same nonce the security headers put in the policy; React Router
      // stamps its own scripts with it.
      nonce: currentNonce(),
      siteName: SITE_NAME,
      build: BUILD,
      timeZone: SITE_TIMEZONE,
      offset: formatOffset(new Date().toISOString(), SITE_TIMEZONE),
    },
    { headers },
  );
}

/** The language cookie a loader corrected reaches the browser. */
export const headers: Route.HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.siteName ?? m.nav_site_fallback() }];

/** Only refetch the session after a mutation, not on every navigation. */
export function shouldRevalidate({ formMethod }: { formMethod?: string }) {
  return formMethod !== undefined && formMethod !== 'GET';
}

export const links: Route.LinksFunction = () => [
  { rel: 'preload', href: '/1f986.svg', as: 'image' },
  { rel: 'manifest', href: '/.vite/manifest.json' },
  { rel: 'icon', type: 'image/svg+xml', href: '/1f986.svg' }, // Twemoji U+1F986 duck emoji
  { rel: 'icon', type: 'image/png', href: '/favicon-96x96.png', sizes: '96x96' },
  { rel: 'shortcut icon', href: '/favicon.ico' },
  { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
];

export function Layout({ children }: { children: ReactNode }) {
  // Error pages may render without the root loader; Automatic is the default.
  const root = useRouteLoaderData<typeof loader>('root');
  const theme = root?.theme ?? 'auto';
  return (
    <html lang={getLocale()} data-bs-theme={initialPalette(theme)} suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta name="renderer" content="webkit" />
        <meta name="force-rendering" content="webkit" />
        <meta name="google" content="notranslate" />
        <meta name="color-scheme" content="light dark" />
        {theme === 'auto' && root?.nonce && (
          <script nonce={root.nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: AUTO_THEME_SCRIPT }} />
        )}
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

/**
 * Puts everything the active routes prefetched (`prefetch()` in their
 * loaders) into the query cache before the page renders, so `useQuery`
 * starts with data on the server and in the browser alike.
 */
function Hydrated({ children }: { children: ReactNode }) {
  const prefetched = useMatches().flatMap((match) => {
    const state = (match.loaderData as { dehydrated?: DehydratedState } | undefined)?.dehydrated;
    return state ? [{ routeId: match.id, state }] : [];
  });
  return prefetched.reduceRight<ReactNode>(
    (inner, { routeId, state }) => (
      <HydrationBoundary key={routeId} state={state}>
        {inner}
      </HydrationBoundary>
    ),
    children,
  );
}

const navLinkClass = ({ isActive }: { isActive: boolean }) => (isActive ? shell.navLinkActive : shell.navLink);

const navLinks = [
  { to: '/problems', label: () => m.nav_problems() },
  { to: '/submissions', label: () => m.nav_submissions() },
  { to: '/contests', label: () => m.nav_contests() },
  { to: '/scoreboards', label: () => m.nav_scoreboards() },
];

export default function App({ loaderData }: Route.ComponentProps) {
  const { user, siteName, build } = loaderData;
  // One cache per browser tab, and a fresh one for every server render.
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // Server-rendered data is fresh; do not refetch it on arrival.
          queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delay={200}>
        <div className={shell.page}>
          <header className={shell.header}>
            <nav aria-label={m.nav_main()} className={`${css.container} ${shell.nav}`}>
              <Link to="/" className={shell.brand}>
                {siteName}
              </Link>
              <div className={shell.navLinks}>
                {navLinks.map((link) => (
                  <NavLink key={link.to} to={link.to} className={navLinkClass}>
                    {link.label()}
                  </NavLink>
                ))}
                {user && user.level >= UserLevel.ADMIN && (
                  <NavLink to="/admin" className={navLinkClass}>
                    {m.nav_admin()}
                  </NavLink>
                )}
              </div>
              <div className={shell.navEnd}>
                {user ? (
                  <>
                    <NavLink to={userPath(user.username)} className={navLinkClass}>
                      {user.username}
                    </NavLink>
                    <NavLink to="/settings" className={navLinkClass}>
                      {m.nav_settings()}
                    </NavLink>
                    <Form method="post" action="/logout" reloadDocument>
                      <Button variant="secondary" size="sm">
                        {m.nav_log_out()}
                      </Button>
                    </Form>
                  </>
                ) : (
                  <>
                    <NavLink to="/login" className={navLinkClass}>
                      {m.nav_login()}
                    </NavLink>
                    <ButtonLink to="/register" size="sm">
                      {m.nav_register()}
                    </ButtonLink>
                  </>
                )}
              </div>
            </nav>
          </header>
          <main className={`${css.container} ${shell.main}`}>
            <Hydrated>
              <Outlet />
            </Hydrated>
          </main>
          <footer className={shell.footer}>
            {/* The software this site runs, not the site itself: that is SITE_NAME, in the header. */}
            {build.commit
              ? rich((inputs) => m.nav_footer_powered_commit(inputs), {
                  software: (
                    <a href="https://yato.cnrkuo.com" target="_blank" rel="noreferrer noopener">
                      YATO Judge
                    </a>
                  ),
                  version: build.version,
                  commit: (
                    <a
                      href={`https://github.com/cnrkuo/yato-judge/commit/${build.commit}`}
                      target="_blank"
                      rel="noreferrer noopener">
                      {build.commit}
                    </a>
                  ),
                })
              : rich((inputs) => m.nav_footer_powered(inputs), {
                  software: (
                    <a href="https://yato.cnrkuo.com" target="_blank" rel="noreferrer noopener">
                      YATO Judge
                    </a>
                  ),
                  version: build.version,
                })}
          </footer>
        </div>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title: string = m.error_page_title();
  let detail: string = m.error_page_detail();
  if (isRouteErrorResponse(error)) {
    const { status } = error;
    // A status code means nothing to most people: name the problem instead.
    if (status === 404) title = m.error_page_not_found();
    else if (status === 403) title = m.error_page_forbidden();
    else if (status >= 500) title = m.error_page_server();
    const given = typeof error.data === 'string' ? error.data : '';
    // A bare "Not found" would only repeat the title.
    if (given && given !== m.error_page_not_found()) detail = given;
    else if (status === 404) detail = m.error_page_not_found_detail();
    else if (error.statusText) detail = error.statusText;
  } else if (import.meta.env.DEV && error instanceof Error) {
    detail = error.message;
  }
  return (
    <main className={shell.errorPage}>
      <h1>{title}</h1>
      <p className={css.muted}>{detail}</p>
      <p>
        <a className={css.button({ variant: 'secondary' })} href="/">
          {m.nav_back_home()}
        </a>
      </p>
    </main>
  );
}
