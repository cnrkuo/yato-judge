import { ORPCError } from '@orpc/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getToken } from '~/lib/session.server';
import { action } from './register';

const api = vi.hoisted(() => ({ auth: { register: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const register = (fields: Record<string, string>) =>
  action({
    request: new Request('http://judge.test/register', { method: 'POST', body: new URLSearchParams(fields) }),
  } as Parameters<typeof action>[0]);

const fields = { email: 'alice@example.com', username: 'alice', password: 'secret12', repeat: 'secret12' };

beforeEach(() => {
  api.auth.register.mockReset();
});

describe('register action', () => {
  it('refuses passwords that do not match, without creating the account', async () => {
    const result = await register({ ...fields, repeat: 'secret13' });
    expect([result, api.auth.register.mock.calls.length]).toEqual([
      { ok: false, error: 'The two passwords do not match' },
      0,
    ]);
  });

  it('logs the new account in and goes to the home page', async () => {
    api.auth.register.mockResolvedValue({ token: 'fresh' });
    const response = (await register(fields)) as Response;
    const cookie = response.headers.get('Set-Cookie') ?? '';
    expect({
      location: response.headers.get('Location'),
      token: await getToken(new Request('http://judge.test/', { headers: { Cookie: cookie } })),
    }).toEqual({ location: '/', token: 'fresh' });
  });

  it('shows why the account could not be created', async () => {
    api.auth.register.mockRejectedValue(new ORPCError('CONFLICT', { message: 'This username is already taken' }));
    expect(await register(fields)).toEqual({ ok: false, error: 'This username is already taken' });
  });
});
