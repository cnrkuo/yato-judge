import { ORPCError } from '@orpc/client';
import { UserLevel } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action, loader } from './problems';

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  problem: { list: vi.fn(), tags: vi.fn(), create: vi.fn() },
}));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

const open = (query: string) =>
  loader({ request: new Request(`http://judge.test/problems?${query}`) } as unknown as Parameters<typeof loader>[0]);

beforeEach(() => {
  api.auth.me.mockReset();
  api.problem.list.mockReset().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
  api.problem.tags.mockReset().mockResolvedValue([]);
  api.problem.create.mockReset();
});

describe('problem list loader', () => {
  it('filters administrators’ list by the tags in the address, and loads the tag list', async () => {
    api.auth.me.mockResolvedValue({ id: 2, level: UserLevel.ADMIN });
    await open('q=+sum+&tag=dp&tag=Graph&tag=dp');
    expect({ input: api.problem.list.mock.calls[0]?.[0], tags: api.problem.tags.mock.calls.length }).toEqual({
      input: { page: 1, pageSize: 50, search: 'sum', tags: ['dp', 'graph'] },
      tags: 1,
    });
  });

  it('ignores tags for everyone else', async () => {
    api.auth.me.mockResolvedValue(null);
    await open('tag=dp');
    expect({ input: api.problem.list.mock.calls[0]?.[0], tags: api.problem.tags.mock.calls.length }).toEqual({
      input: { page: 1, pageSize: 50, search: undefined },
      tags: 0,
    });
  });
});

describe('problem list action', () => {
  it('creates a draft and opens its editor', async () => {
    api.problem.create.mockResolvedValue({ id: 8 });
    const response = (await action({
      request: new Request('http://judge.test/problems', {
        method: 'POST',
        body: new URLSearchParams({ title: 'Sum' }),
      }),
    } as unknown as Parameters<typeof action>[0])) as Response;
    expect([api.problem.create.mock.calls[0]?.[0], response.headers.get('Location')]).toEqual([
      { title: 'Sum' },
      '/problems/8/edit',
    ]);
  });
});

describe('problem list action, refused', () => {
  it('says why on the list', async () => {
    api.problem.create.mockRejectedValue(new ORPCError('FORBIDDEN', { message: 'Administrators only' }));
    const result = await action({
      request: new Request('http://judge.test/problems', {
        method: 'POST',
        body: new URLSearchParams({ title: 'Sum' }),
      }),
    } as unknown as Parameters<typeof action>[0]);
    expect(result).toEqual({ ok: false, error: 'Administrators only' });
  });
});
