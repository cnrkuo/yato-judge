import { describe, expect, it, vi } from 'vitest';
import { loader as boards } from './boards';
import { loader as contests } from './contests';

const api = vi.hoisted(() => ({ contest: { list: vi.fn() }, board: { list: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

/** The contest and scoreboard lists load the same way. */
describe.each([
  ['contest', contests, api.contest.list],
  ['scoreboard', boards, api.board.list],
])('%s list loader', (_, loader, list) => {
  it('asks for the page named in the address', async () => {
    list.mockResolvedValue({ items: [] });
    await loader({ request: new Request('http://judge.test/list?page=3&size=20') } as never);
    expect(list.mock.calls[0]?.[0]).toEqual({ page: 3, pageSize: 20 });
  });
});
