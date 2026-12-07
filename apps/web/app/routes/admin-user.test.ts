import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action } from './admin-user';

const api = vi.hoisted(() => ({ admin: { updateUser: vi.fn() }, user: { get: vi.fn() } }));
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

  it('clears a blank nickname', async () => {
    await save({ nickname: '   ' });
    expect(sent().nickname).toBeNull();
  });
});
