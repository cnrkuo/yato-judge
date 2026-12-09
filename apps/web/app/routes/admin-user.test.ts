import { ORPCError } from '@orpc/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action, loader } from './admin-user';

const api = vi.hoisted(() => ({
  admin: { updateUser: vi.fn(), getUser: vi.fn(), resetUserRateLimits: vi.fn() },
  user: { get: vi.fn() },
}));
vi.mock('~/lib/orpc', () => ({ api }));

const save = (fields: Record<string, string>) =>
  action({
    request: new Request('http://judge.test/admin/users/alice', {
      method: 'POST',
      body: new URLSearchParams({ username: 'alice', nickname: '', allowedNetworks: '', ...fields }),
    }),
    params: { username: 'alice' },
  } as unknown as Parameters<typeof action>[0]).catch((thrown: unknown) => thrown);

/** What the action asked the API to change. */
const sent = () => api.admin.updateUser.mock.calls[0]?.[0];

beforeEach(() => {
  api.user.get.mockReset().mockResolvedValue({ id: 7, username: 'alice' });
  api.admin.updateUser.mockReset().mockResolvedValue({ ok: true });
  api.admin.getUser.mockReset();
  api.admin.resetUserRateLimits.mockReset().mockResolvedValue({ ok: true });
});

describe('admin user loader', () => {
  it('adds the allowed networks to the public profile', async () => {
    api.admin.getUser.mockResolvedValue({ email: 'alice@example.com', allowedNetworks: ['10.0.0.0/8'] });
    const data = await loader({
      request: new Request('http://judge.test/admin/users/alice'),
      params: { username: 'alice' },
    } as unknown as Parameters<typeof loader>[0]);
    expect(data).toEqual({ id: 7, username: 'alice', allowedNetworks: ['10.0.0.0/8'] });
  });
});

describe('admin user action', () => {
  it('sends the username only when it changed', async () => {
    await save({ username: 'Alice' });
    expect(sent()).not.toHaveProperty('username');
  });

  it('moves to the new address after a rename', async () => {
    const thrown = (await save({ username: 'Alicia' })) as Response;
    expect([sent().username, thrown.headers.get('Location')]).toEqual(['Alicia', '/admin/users/alicia']);
  });

  it('reads allowed networks separated by spaces or commas, each once', async () => {
    await save({ allowedNetworks: '192.168.222.27, 10.0.0.0/8 192.168.222.27/32' });
    expect(sent().allowedNetworks).toEqual(['192.168.222.27/32', '10.0.0.0/8']);
  });

  it('refuses an entry that is not an address, without saving', async () => {
    const result = await save({ allowedNetworks: '192.168.222.27 lab-3' });
    expect([result, api.admin.updateUser.mock.calls.length]).toEqual([
      { ok: false, error: '"lab-3" is not an IP address or network, like 192.168.222.27' },
      0,
    ]);
  });

  it('sets a new password only when one is typed, and says the user was logged out', async () => {
    const result = await save({ newPassword: 'n3w-secret' });
    expect([sent().newPassword, result]).toEqual([
      'n3w-secret',
      { ok: true, data: { ok: true }, message: 'Saved. The user has been logged out everywhere.' },
    ]);
  });

  it('keeps the password when the field is blank', async () => {
    await save({ newPassword: '' });
    expect(sent()).not.toHaveProperty('newPassword');
  });

  it('clears a blank nickname', async () => {
    await save({ nickname: '   ' });
    expect(sent().nickname).toBeNull();
  });

  it('stays on the page and says why a rename was refused', async () => {
    api.admin.updateUser.mockRejectedValue(new ORPCError('CONFLICT', { message: 'This username is already taken' }));
    expect(await save({ username: 'bob' })).toMatchObject({ ok: false, error: 'This username is already taken' });
  });
});

describe('admin user action: rate limits', () => {
  it('clears the rate limits of the account the page is about, changing nothing else', async () => {
    const result = await save({ intent: 'limits' });
    expect([api.admin.resetUserRateLimits.mock.calls[0]?.[0], api.admin.updateUser.mock.calls.length, result]).toEqual([
      { userId: 7 },
      0,
      {
        intent: 'limits',
        ok: true,
        data: { ok: true },
        message: "Account rate limits cleared. Limits on this user's address still apply.",
      },
    ]);
  });

  it('says why clearing was refused', async () => {
    api.admin.resetUserRateLimits.mockRejectedValue(
      new ORPCError('FORBIDDEN', { message: 'You may only clear the rate limits of users ranked below you' }),
    );
    expect(await save({ intent: 'limits' })).toMatchObject({
      intent: 'limits',
      ok: false,
      error: 'You may only clear the rate limits of users ranked below you',
    });
  });
});
