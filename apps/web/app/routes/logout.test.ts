import { ORPCError } from '@orpc/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeCookie } from '~/lib/locale.server';
import { getToken, startSession } from '~/lib/session.server';
import { action } from './logout';

const api = vi.hoisted(() => ({ auth: { logout: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const logOut = async () =>
  (await action({
    request: new Request('http://judge.test/logout', {
      method: 'POST',
      headers: { Cookie: await startSession('token') },
    }),
  } as Parameters<typeof action>[0])) as Response;

/** The session the browser keeps after applying `response`'s cookie. */
const sessionAfter = (response: Response) =>
  getToken(new Request('http://judge.test/', { headers: { Cookie: response.headers.get('Set-Cookie') ?? '' } }));

beforeEach(() => {
  api.auth.logout.mockReset();
});

describe('logout action', () => {
  it('revokes the token and drops the cookie', async () => {
    api.auth.logout.mockResolvedValue({ ok: true });
    const response = await logOut();
    expect({ revoked: api.auth.logout.mock.calls.length, session: await sessionAfter(response) }).toEqual({
      revoked: 1,
      session: undefined,
    });
  });

  it("forgets the language, so the next visitor's browser decides", async () => {
    api.auth.logout.mockResolvedValue({ ok: true });
    const response = await logOut();
    expect(response.headers.get('Set-Cookie')).toContain(localeCookie('auto'));
  });

  it('drops the cookie even when the API cannot revoke the token', async () => {
    api.auth.logout.mockRejectedValue(new ORPCError('SERVICE_UNAVAILABLE'));
    expect(await sessionAfter(await logOut())).toBeUndefined();
  });
});
