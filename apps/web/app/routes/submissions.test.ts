import { Verdict } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loader } from './submissions';

const api = vi.hoisted(() => ({ submission: { list: vi.fn() }, contest: { get: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

/** The list query the page asks the API for at `query`. */
async function listInputFor(query: string) {
  await loader({ request: new Request(`http://judge.test/submissions?${query}`) } as unknown as Parameters<
    typeof loader
  >[0]);
  return api.submission.list.mock.calls[0]?.[0];
}

beforeEach(() => {
  api.submission.list.mockReset().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
});

describe('submission list loader', () => {
  it('filters by the problem, author and verdict in the address', async () => {
    expect(await listInputFor(`problem=3&user=alice&verdict=${Verdict.WA}`)).toMatchObject({
      problemId: 3,
      username: 'alice',
      verdict: Verdict.WA,
    });
  });

  it('ignores filters that are not valid', async () => {
    expect(await listInputFor('problem=-1&verdict=999&user=')).toMatchObject({
      problemId: undefined,
      username: undefined,
      verdict: undefined,
    });
  });
});

describe('submission list loader, in a contest', () => {
  it("lists the contest's submissions and gets its bar", async () => {
    api.contest.get.mockResolvedValue({ title: 'Weekly', canEnter: true, canManage: true, problems: [] });
    const { contest } = await loader({
      request: new Request('http://judge.test/submissions?contest=9'),
    } as unknown as Parameters<typeof loader>[0]);
    expect([api.submission.list.mock.calls[0]?.[0].contestId, contest?.title]).toEqual([9, 'Weekly']);
  });
});
