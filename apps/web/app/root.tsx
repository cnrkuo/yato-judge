import { type DehydratedState, HydrationBoundary, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserLevel } from '@yato/contract';
import { type ReactNode, useState } from 'react';
import {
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
} from 'react-router';
import type { Route } from './+types/root';
import { api, as } from './lib/api.server';
import './lib/locale';
import { userPath } from './lib/params';
import { SITE_NAME, SITE_TIMEZONE } from './lib/site.server';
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
  return {
    user,
    siteName: SITE_NAME,
    timeZone: SITE_TIMEZONE,
    offset: formatOffset(new Date().toISOString(), SITE_TIMEZONE),
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.siteName ?? m.site_name_fallback() }];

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
  return (
    // Dark mode only: Bootstrap's dark palette, fixed for every visitor.
    <html lang={getLocale()} data-bs-theme="dark">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta name="renderer" content="webkit" />
        <meta name="force-rendering" content="webkit" />
        <meta name="google" content="notranslate" />
        <meta name="color-scheme" content="dark" />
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

const navLinks = () => [
  { to: '/problems', label: m.nav_problems() },
  { to: '/submissions', label: m.nav_submissions() },
  { to: '/contests', label: m.nav_contests() },
  { to: '/scoreboards', label: m.nav_scoreboards() },
];

export default function App({ loaderData }: Route.ComponentProps) {
  const { user, siteName } = loaderData;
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
                {navLinks().map((link) => (
                  <NavLink key={link.to} to={link.to} className={navLinkClass}>
                    {link.label}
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
                    <Form method="post" action="/logout">
                      <Button variant="secondary" size="sm">
                        {m.nav_log_out()}
                      </Button>
                    </Form>
                  </>
                ) : (
                  <>
                    <NavLink to="/login" className={navLinkClass}>
                      {m.nav_log_in()}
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
            &copy; {new Date().getFullYear()} {siteName} · {loaderData.timeZone} ({loaderData.offset})
          </footer>
        </div>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title: string = m.error_title();
  let detail: string = m.error_detail();
  if (isRouteErrorResponse(error)) {
    title =
      error.status === 404
        ? m.error_not_found()
        : error.status === 403
          ? m.error_access_denied()
          : m.error_status({ status: error.status });
    detail = typeof error.data === 'string' && error.data ? error.data : error.statusText || detail;
  } else if (import.meta.env.DEV && error instanceof Error) {
    detail = error.message;
  }
  return (
    <main className={shell.errorPage}>
      <h1>{title}</h1>
      <p className={css.muted}>{detail}</p>
      <p>
        <a className={css.button({ variant: 'secondary' })} href="/">
          {m.error_home()}
        </a>
      </p>
    </main>
  );
}
