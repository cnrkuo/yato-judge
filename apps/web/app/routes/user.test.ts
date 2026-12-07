import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loader } from './user';

const api = vi.hoisted(() => ({ user: { get: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const open = () =>
  loader({
    request: new Request('http://judge.test/users/alice'),
    params: { username: 'alice' },
  } as unknown as Parameters<typeof loader>[0]);

beforeEach(() => {
  api.user.get.mockReset();
});

describe('user profile loader', () => {
  it('sends the introduction as HTML', async () => {
    api.user.get.mockResolvedValue({ username: 'alice', introduction: '> Stay hungry.' });
    expect((await open()).introduction).toContain('<blockquote>');
  });

  it('sends no introduction for a profile without one', async () => {
    api.user.get.mockResolvedValue({ username: 'alice', introduction: '' });
    expect((await open()).introduction).toBeNull();
  });
});
