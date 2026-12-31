import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { type ComponentType, useEffect } from 'react';
import { createRoutesStub } from 'react-router';
import { afterEach } from 'vitest';
import { TipLayer } from '~/ui/overlays/tooltip';

/** Test-only helpers for component tests (jsdom). Not part of the build. */

// Vitest runs without globals here, so Testing Library cannot clean up by itself.
afterEach(cleanup);

// jsdom hides a closed popover, as a browser does, but has no methods to open one.
HTMLElement.prototype.showPopover ??= function (this: HTMLElement) {
  this.removeAttribute('popover');
};
HTMLElement.prototype.hidePopover ??= function (this: HTMLElement) {
  this.setAttribute('popover', 'manual');
};

export interface RootData {
  user: { id: number; username: string; level: number } | null;
  siteName: string;
  timeZone: string;
  offset: string;
}

/**
 * Renders `Page` at `url` below a stand-in for the root route, so
 * `useRoot()`, links and search params work as on the site, and waits for
 * it to appear and for its effects, which React may run a moment later.
 * `Page` may read `useActionData` after `action` runs.
 */
export async function renderPage(
  Page: ComponentType,
  {
    url = '/',
    root = {},
    action,
  }: { url?: string; root?: Partial<RootData>; action?: (args: { request: Request }) => unknown } = {},
) {
  const data: RootData = { user: null, siteName: 'Judge', timeZone: 'Asia/Taipei', offset: '+08:00', ...root };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const effects = Promise.withResolvers<void>();
  // The last component of the page, so the last to run its effect.
  const Settled = () => {
    useEffect(() => effects.resolve(), []);
    return null;
  };
  const Stub = createRoutesStub([
    {
      id: 'root',
      path: '/',
      loader: () => data,
      HydrateFallback: () => null,
      Component: () => (
        <QueryClientProvider client={client}>
          <main data-testid="page">
            <Page />
          </main>
          <TipLayer />
          <Settled />
        </QueryClientProvider>
      ),
      action,
    },
  ]);
  const rendered = render(<Stub initialEntries={[url]} />);
  await screen.findByTestId('page');
  await act(() => effects.promise);
  return rendered;
}

/** An `action` for `renderPage` that records the fields of each form posted to it. */
export function formRecorder() {
  const posted: Record<string, FormDataEntryValue>[] = [];
  const action = async ({ request }: { request: Request }) => {
    posted.push(Object.fromEntries(await request.formData()));
    return null;
  };
  return { posted, action };
}
