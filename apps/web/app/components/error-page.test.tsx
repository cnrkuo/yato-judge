// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRoutesStub, data } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorPage } from './error-page';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Opens a page whose loader throws `thrown`, and waits for the page that error gets. */
async function open(thrown: unknown, url = '/') {
  const Stub = createRoutesStub([
    {
      path: '*',
      loader: () => {
        throw thrown;
      },
      HydrateFallback: () => null,
      Component: () => null,
      ErrorBoundary: ErrorPage,
    },
  ]);
  const { container } = render(<Stub initialEntries={[url]} />);
  const title = (await screen.findByRole('heading', { level: 1 })).textContent;
  return { title, text: container.textContent ?? '' };
}

const refused = (status: number, reason: unknown = null, url?: string) => open(data(reason, { status }), url);
const picture = () => document.querySelector('img');
const button = (name: string) => screen.queryByRole('button', { name });

/** Where a button leads when the browser loads that page itself; undefined when the router would stay on this one. */
function pageLoadedBy(link: HTMLElement | null): string | null | undefined {
  let loads = false;
  const listener = (event: Event) => {
    loads = !event.defaultPrevented;
    // jsdom loads no pages.
    event.preventDefault();
  };
  document.addEventListener('click', listener, { once: true });
  fireEvent.click(link as HTMLElement);
  return loads ? link?.getAttribute('href') : undefined;
}

/** What React Router leaves of an error thrown on the server, so that nothing of it leaks. */
const SERVER_ERROR = new Error('Unexpected Server Error');

describe('ErrorPage', () => {
  it.each([
    [403, 'Access denied'],
    [404, 'Not found'],
    [409, 'This conflicts with existing data'],
    [413, 'Too large to send'],
    [429, 'Too many requests'],
    [500, 'The server ran into a problem'],
  ])('names the problem behind a %i, next to the picture for it', async (status, title) => {
    const page = await refused(status);
    expect([page.title, picture()?.getAttribute('alt')]).toEqual([title, `A cat acting out HTTP status ${status}`]);
  });

  it.each([400, 405, 418, 507])('says no more than that the page did not load after a %i', async (status) => {
    const page = await refused(status);
    expect(page.title).toBe('This page did not load');
    expect(page.text).toContain('An unexpected error stopped it. Try reloading the page.');
  });

  it.each([502, 503, 504])('says that the server does not answer after a %i from a proxy', async (status) => {
    expect((await refused(status)).title).toBe('The server is not answering');
  });

  it.each([
    [403, 'Only administrators can create contests.', 'Your account cannot open this page.'],
    [400, 'page must be positive (was 0)', 'An unexpected error stopped it.'],
  ])('shows the reason that the server gave for a %i', async (status, reason, instead) => {
    const { text } = await refused(status, reason);
    expect(text).toContain(reason);
    expect(text).not.toContain(instead);
  });

  it('says what to do about a 404 instead of repeating that nothing was found', async () => {
    const { text } = await refused(404, 'Problem not found');
    expect(text).toContain('There is nothing at this address.');
    expect(text).not.toContain('Problem not found');
  });

  it.each([
    ["React Router's own words", 405, 'Error: You made a POST request to "/about" but did not provide an `action`'],
    ["a proxy's page", 413, '<html><head><title>413 Request Entity Too Large</title></head></html>'],
    ["a proxy's problem details", 413, '{"type":"about:blank","title":"Content Too Large","status":413}'],
    ["a failing server's answer", 500, 'connect ECONNREFUSED 10.0.0.3:5432'],
    ['anything that is not text', 400, { secret: 'field' }],
  ])('keeps %s to itself', async (_what, status, answer) => {
    const { text } = await refused(status, answer);
    expect(text).not.toMatch(/Error:|<html|Too Large|about:blank|ECONNREFUSED|secret|object/);
  });

  it('gives an error thrown on the server the page of a 500', async () => {
    const page = await open(SERVER_ERROR);
    expect([page.title, picture()?.getAttribute('alt')]).toEqual([
      'The server ran into a problem',
      'A cat acting out HTTP status 500',
    ]);
  });

  it.each(['Failed to fetch', 'network error', 'NetworkError when attempting to fetch resource.', 'Load failed'])(
    'says that the server does not answer when the browser cannot reach it (%s)',
    async (message) => {
      expect((await open(new TypeError(message))).title).toBe('The server is not answering');
    },
  );

  it("does not blame the server for an error in the page's own script", async () => {
    vi.stubEnv('DEV', false);
    const page = await open(new TypeError("Cannot read properties of undefined (reading 'network')"));
    expect(page.title).toBe('This page did not load');
    expect(page.text).toContain('An unexpected error stopped it. Try reloading the page.');
    expect(page.text).not.toMatch(/undefined|server/i);
  });

  it('shows a developer what went wrong', async () => {
    expect((await open(new Error('no such column: users.nick'))).text).toContain('no such column: users.nick');
  });

  it.each([409, 413, 429, 500, 503])('offers to load the page again after a %i', async (status) => {
    await refused(status, null, '/problems?page=2#row-3');
    // Without the fragment, or the browser would only scroll.
    expect(pageLoadedBy(button('Reload'))).toBe('/problems?page=2');
  });

  it.each([403, 404])('does not offer to load the page again after a %i, which would not help', async (status) => {
    await refused(status);
    expect(button('Reload')).toBeNull();
  });

  it('leads back to the home page, and leaves the error behind', async () => {
    await refused(404);
    expect(pageLoadedBy(button('Home'))).toBe('/');
  });
});

describe("ErrorPage's picture", () => {
  it.each([400, 403, 404, 405, 409, 413, 429, 500])('comes from this site for a %i', async (status) => {
    await refused(status);
    expect(picture()?.getAttribute('src')).toMatch(/^\/.*\.jpg$/);
  });

  it.each([
    ['a proxy says that the server is down', data(null, { status: 502 })],
    ['the browser cannot reach the server', new TypeError('Failed to fetch')],
  ])('is not there, nor its credit, when %s and could not send it', async (_when, error) => {
    const { text } = await open(error);
    expect(picture()).toBeNull();
    expect(text).not.toContain('Tomomi Imura');
  });

  it('says nothing to a screen reader when it does not stand for a status', async () => {
    await refused(400);
    expect(picture()?.getAttribute('alt')).toBe('');
  });

  it('credits the photographer, the licence and http.cat', async () => {
    const { text } = await refused(404);
    expect(text).toContain('Photo: Tomomi Imura / CC BY 2.0 / http.cat');
  });
});
