import { ORPCError } from '@orpc/client';
import { ContestPhase } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withLocale } from '~/lib/locale.server';
import { action, loader } from './problem';

const api = vi.hoisted(() => ({
  problem: { get: vi.fn(), stats: vi.fn(), listAttachments: vi.fn() },
  contest: { get: vi.fn() },
  submission: { create: vi.fn() },
}));
vi.mock('~/lib/orpc', () => ({ api }));

/** Contest 9, which lists `problemIds`. */
const contest = (problemIds: number[]) => ({
  title: 'Weekly',
  canEnter: true,
  canManage: false,
  phase: ContestPhase.RUNNING,
  problems: problemIds.map((problemId) => ({ problemId, tag: 'A', title: 'Sum', canOpen: true })),
});

const open = (url: string, request = new Request(url)) =>
  loader({ request, params: { id: '3' } } as unknown as Parameters<typeof loader>[0]);

const submitCode = (url: string) =>
  action({
    request: new Request(url, {
      method: 'POST',
      body: new URLSearchParams({ language: 'py3', code: 'print(3)' }),
    }),
    params: { id: '3' },
  } as unknown as Parameters<typeof action>[0]);

beforeEach(() => {
  for (const group of Object.values(api)) for (const procedure of Object.values(group)) procedure.mockReset();
  api.problem.get.mockResolvedValue({ id: 3, title: 'Sum', content: '**bold**' });
  api.problem.stats.mockResolvedValue({ verdicts: [], fastest: [] });
  api.problem.listAttachments.mockResolvedValue([]);
});

describe('problem loader', () => {
  it('shows the contest bar of a contest that lists the problem', async () => {
    api.contest.get.mockResolvedValue(contest([3, 4]));
    expect((await open('http://judge.test/problems/3?contest=9')).contest).toMatchObject({ id: 9 });
  });

  it('leaves out the bar of a contest that does not list the problem', async () => {
    api.contest.get.mockResolvedValue(contest([4]));
    expect((await open('http://judge.test/problems/3?contest=9')).contest).toBeNull();
  });

  it('sends the statement as HTML, never as its Markdown source', async () => {
    const { problem, statement } = await open('http://judge.test/problems/3');
    expect({ content: problem.content, statement }).toEqual({
      content: undefined,
      statement: expect.stringContaining('<strong>bold</strong>'),
    });
  });

  it.each([
    ['en', 'Input'],
    ['zh-TW', '輸入'],
  ])('captions the samples in the language of the request (%s)', async (language, caption) => {
    api.problem.get.mockResolvedValue({ id: 3, title: 'Sum', content: '```input\n1 2\n```' });
    const request = new Request('http://judge.test/problems/3', { headers: { 'accept-language': language } });
    const { statement } = await withLocale(request, () => open(request.url, request));
    expect(statement).toContain(`<figcaption>${caption}</figcaption>`);
  });
});

describe('problem action', () => {
  it('opens the new submission, telling it to wait for the queued write', async () => {
    api.submission.create.mockResolvedValue({ id: 41 });
    const response = (await submitCode('http://judge.test/problems/3')) as Response;
    expect(response.headers.get('Location')).toBe('/submissions/41?new=1');
  });

  it('keeps the contest of a submission made from a contest', async () => {
    api.submission.create.mockResolvedValue({ id: 41 });
    const response = (await submitCode('http://judge.test/problems/3?contest=9')) as Response;
    expect(response.headers.get('Location')).toBe('/submissions/41?new=1&contest=9');
  });

  it('submits in the chosen language', async () => {
    api.submission.create.mockResolvedValue({ id: 41 });
    await submitCode('http://judge.test/problems/3');
    expect(api.submission.create.mock.calls[0]?.[0]).toEqual({ problemId: 3, language: 'py3', code: 'print(3)' });
  });
});

describe('problem action, refused', () => {
  it('says why instead of leaving the page', async () => {
    api.submission.create.mockRejectedValue(new ORPCError('TOO_MANY_REQUESTS', { message: 'Wait 10 seconds' }));
    expect(await submitCode('http://judge.test/problems/3')).toEqual({ ok: false, error: 'Wait 10 seconds' });
  });
});
