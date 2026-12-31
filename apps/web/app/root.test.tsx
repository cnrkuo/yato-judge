// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { createRoutesStub, data, Form } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as root from './root';
import * as boundary from './routes/error-boundary';

const api = vi.hoisted(() => ({ auth: { me: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
beforeEach(() => {
  api.auth.me.mockReset().mockResolvedValue(null);
});

const alice = { id: 7, username: 'alice', level: 1, theme: 'dark', locale: 'zh-TW' };
/** What the root's loader gives the site. */
const site = {
  user: null as typeof alice | null | undefined,
  theme: 'auto',
  siteName: 'Lab Judge',
  build: { version: '1.2.3', commit: null },
  timeZone: 'Asia/Taipei',
  offset: '+08:00',
};

const Page = () => <h1>The page</h1>;
const BrokenPage = () => {
  throw new Error('no such field');
};
const FormPage = () => (
  <Form method="post">
    <h1>The form</h1>
    <button type="submit">Send</button>
  </Form>
);

type StubRoute = NonNullable<Parameters<typeof createRoutesStub>[0][number]['children']>[number];

/** Opens the page `page` on a site of the real root, header and footer included. */
async function visit(page: Partial<StubRoute>, loader: () => unknown = () => site) {
  const Stub = createRoutesStub([
    {
      id: 'root',
      path: '/',
      loader,
      HydrateFallback: () => null,
      shouldRevalidate: root.shouldRevalidate,
      Component: root.default as ComponentType,
      ErrorBoundary: root.ErrorBoundary as ComponentType,
      children: [
        {
          Component: boundary.default,
          ErrorBoundary: boundary.ErrorBoundary as ComponentType,
          children: [{ path: 'page', Component: Page, ...page } as StubRoute],
        },
      ],
    },
  ]);
  render(<Stub initialEntries={['/page']} />);
  await screen.findByRole('heading', { level: 1 });
}

/** The parts of the site that an error must leave in place. */
const frame = () => ({
  header: within(screen.getByRole('banner')).getByRole('link', { name: 'Lab Judge' }).getAttribute('href'),
  footer: screen.getByRole('contentinfo').textContent,
  main: within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent,
});
const intact = { header: '/', footer: 'Powered by YATO Judge v1.2.3 · About' };

describe('the site around an error', () => {
  it('keeps its header and footer when a page refuses the visitor', async () => {
    await visit({
      loader: () => {
        throw data('Only administrators can create contests.', { status: 403 });
      },
    });
    expect(frame()).toEqual({ ...intact, main: 'Access denied' });
  });

  it('keeps them when a page breaks while it is drawn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await visit({ Component: BrokenPage });
    expect(frame()).toEqual({ ...intact, main: 'This page did not load' });
  });

  it('keeps them when a form is sent while the server does not answer', async () => {
    let connected = true;
    const answer = <T,>(value: T) => {
      if (!connected) throw new TypeError('Failed to fetch');
      return value;
    };
    await visit({ action: () => answer(null), Component: FormPage }, () => answer(site));
    connected = false;
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByRole('heading', { name: 'The server is not answering' });
    expect(frame()).toEqual({ ...intact, main: 'The server is not answering' });
  });

  it('is not there to keep when the root itself fails, but the error page is', async () => {
    await visit({}, () => {
      throw data(null, { status: 500 });
    });
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe(
      'The server ran into a problem',
    );
  });
});

describe('the session in the header', () => {
  const account = () => ['Log in', 'Register', 'Log out'].filter((name) => screen.queryAllByText(name).length > 0);

  it('offers a guest to log in or register', async () => {
    await visit({});
    expect(account()).toEqual(['Log in', 'Register']);
  });

  it('offers neither that nor an account while it is unknown who the visitor is', async () => {
    await visit({}, () => ({ ...site, user: undefined }));
    expect(account()).toEqual([]);
  });

  type Mutation = Parameters<typeof root.shouldRevalidate>[0];
  it.each<[string, boolean, Mutation]>([
    ['a form that worked', true, { formMethod: 'POST', actionResult: null, actionStatus: 200 }],
    ['a form that the server refused', false, { formMethod: 'POST', actionResult: 'No', actionStatus: 403 }],
    ['a form that nobody answered', false, { formMethod: 'POST', actionResult: new TypeError('Failed to fetch') }],
    ['a search', false, { formMethod: 'GET' }],
    ['a click on a link', false, {}],
  ])('after %s, is asked for again: %s', (_what, again, mutation) => {
    expect(root.shouldRevalidate(mutation)).toBe(again);
  });
});

describe('the root loader', () => {
  const load = async (headers: HeadersInit = {}) => {
    const request = new Request('http://judge.test/', { headers });
    const answer = await root.loader({ request } as unknown as Parameters<typeof root.loader>[0]);
    return {
      user: answer.data.user,
      theme: answer.data.theme,
      cookie: new Headers(answer.init?.headers).get('Set-Cookie'),
    };
  };

  it('serves the user in the theme and language they chose', async () => {
    api.auth.me.mockResolvedValue(alice);
    const { user, theme, cookie } = await load();
    expect([user, theme, cookie]).toEqual([alice, 'dark', expect.stringContaining('yato_locale=zh-TW;')]);
  });

  it('serves the site without knowing the user while the API does not answer, and keeps their language', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const outage = new TypeError('fetch failed');
    api.auth.me.mockRejectedValue(outage);
    expect(await load({ Cookie: 'yato_locale=zh-TW' })).toEqual({ user: undefined, theme: 'auto', cookie: null });
    expect(log).toHaveBeenCalledWith(outage);
  });
});

describe('the title of the browser tab', () => {
  const title = (error?: unknown) =>
    root.meta({ loaderData: site, error } as unknown as Parameters<typeof root.meta>[0]);

  it('is the name of the site for a page without a title of its own', () => {
    expect(title()).toEqual([{ title: 'Lab Judge' }]);
  });

  it('names the problem after an error', () => {
    expect(title(new Error('Unexpected Server Error'))).toEqual([{ title: 'The server ran into a problem' }]);
  });
});
