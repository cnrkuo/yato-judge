import { describe, expect, it, vi } from 'vitest';
import { loader } from './home';

const api = vi.hoisted(() => ({ problem: { list: vi.fn() }, contest: { list: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

describe('home loader', () => {
  it('sends the problems and contests with the page', async () => {
    api.problem.list.mockResolvedValue({ items: ['a problem'] });
    api.contest.list.mockResolvedValue({ items: ['a contest'] });
    const { dehydrated } = await loader({ request: new Request('http://judge.test/') } as never);
    expect(dehydrated.queries.map((query) => query.state.data)).toEqual([
      { items: ['a problem'] },
      { items: ['a contest'] },
    ]);
  });
});
