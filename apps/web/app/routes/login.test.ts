import { ORPCError } from '@orpc/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeCookie } from '~/lib/locale.server';
import { getToken, startSession } from '~/lib/session.server';
import { action, loader } from './login';

const api = vi.hoisted(() => ({ auth: { me: vi.fn(), login: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

type LoaderArgs = Parameters<typeof loader>[0];
type ActionArgs = Parameters<typeof action>[0];

const visit = async (next: string, token?: string) =>
  loader({
    request: new Request(`http://judge.test/login?next=${encodeURIComponent(next)}`, {
      headers: token ? { Cookie: await startSession(token) } : {},
    }),
  } as LoaderArgs).catch((thrown: unknown) => thrown);

const logIn = (fields: Record<string, string>) =>
  action({
    request: new Request('http://judge.test/login', { method: 'POST', body: new URLSearchParams(fields) }),
  } as ActionArgs);

beforeEach(() => {
  api.auth.me.mockReset();
  api.auth.login.mockReset();
});

describe('login loader', () => {
  it.each([
    ['a same-site path', '/problems/3?tab=stats', '/problems/3?tab=stats'],
    ['another site', 'https://evil.example/', '/'],
    ['a protocol-relative address', '//evil.example/', '/'],
    ['a backslash trick', '/\\evil.example/', '/'],
    // Browsers drop tabs from a URL, which leaves `//evil.example/`.
    ['a tab between two slashes', '/\t/evil.example/', '/'],
    ['a tab that React Router moves between two slashes', '/./\t/evil.example/', '/'],
  ])('takes %s as the destination after logging in', async (_, next, kept) => {
    expect(await visit(next)).toEqual({ next: kept });
  });

  it('sends a visitor who is already logged in on to the destination', async () => {
    api.auth.me.mockResolvedValue({ id: 1, username: 'alice' });
    const thrown = (await visit('/contests', 'token')) as Response;
    expect([thrown.status, thrown.headers.get('Location')]).toEqual([302, '/contests']);
  });

  it('shows the form when the session cookie is stale', async () => {
    api.auth.me.mockResolvedValue(null);
    expect(await visit('/contests', 'expired')).toEqual({ next: '/contests' });
  });
});

describe('login action', () => {
  it('starts a session with the new token and goes on to the destination', async () => {
    api.auth.login.mockResolvedValue({ token: 'fresh', user: { locale: 'auto' } });
    const response = (await logIn({ identifier: 'alice', password: 'pw', next: '/contests' })) as Response;
    const cookie = response.headers.get('Set-Cookie') ?? '';
    expect({
      location: response.headers.get('Location'),
      token: await getToken(new Request('http://judge.test/', { headers: { Cookie: cookie } })),
    }).toEqual({ location: '/contests', token: 'fresh' });
  });

  it('never redirects off the site, whatever the form says', async () => {
    api.auth.login.mockResolvedValue({ token: 'fresh', user: { locale: 'auto' } });
    const response = (await logIn({ identifier: 'alice', password: 'pw', next: '//evil.example' })) as Response;
    expect(response.headers.get('Location')).toBe('/');
  });

  it("sets the page's language from the user's choice", async () => {
    api.auth.login.mockResolvedValue({ token: 'fresh', user: { locale: 'zh-TW' } });
    const response = (await logIn({ identifier: 'alice', password: 'pw', next: '/' })) as Response;
    expect(response.headers.get('Set-Cookie')).toContain(localeCookie('zh-TW'));
  });

  it('shows why the login failed', async () => {
    api.auth.login.mockRejectedValue(new ORPCError('UNAUTHORIZED', { message: 'Wrong e-mail or password' }));
    expect(await logIn({ identifier: 'alice', password: 'nope' })).toEqual({
      ok: false,
      error: 'Wrong e-mail or password',
    });
  });
});
