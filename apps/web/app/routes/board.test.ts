import { describe, expect, it, vi } from 'vitest';
import { loader } from './board';

const api = vi.hoisted(() => ({ board: { get: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

describe('scoreboard loader', () => {
  it('sends the announcement as HTML', async () => {
    api.board.get.mockResolvedValue({ id: 2, announce: '*Welcome*' });
    const { announce } = await loader({
      request: new Request('http://judge.test/scoreboards/2'),
      params: { id: '2' },
    } as unknown as Parameters<typeof loader>[0]);
    expect(announce).toContain('<em>Welcome</em>');
  });
});
