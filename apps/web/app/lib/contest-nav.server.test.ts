import { ORPCError } from '@orpc/client';
import { ContestPhase } from '@yato/contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contestNavData } from './contest-nav';
import { contestNav } from './contest-nav.server';

const api = vi.hoisted(() => ({ contest: { get: vi.fn() } }));
vi.mock('./orpc', () => ({ api }));

const contest = (overrides: Record<string, unknown> = {}) => ({
  title: 'Weekly',
  canEnter: true,
  canManage: false,
  phase: ContestPhase.RUNNING,
  startAt: '2026-12-14T09:00:00.000Z',
  endAt: '2026-12-14T12:00:00.000Z',
  cppReference: false,
  problems: [
    { problemId: 12, tag: 'A', title: 'Sum', canOpen: true, state: 1 },
    { problemId: 15, tag: 'B', title: 'Paths', canOpen: false, state: 0 },
  ],
  ...overrides,
});

const navFor = (url: string) => contestNav(new Request(url));

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  api.contest.get.mockReset();
});

describe('contestNav', () => {
  it('describes the contest of ?contest=, with only the problems the viewer may open', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-14T10:00:00.000Z'), toFake: ['Date'] });
    api.contest.get.mockResolvedValue(contest());
    expect(await navFor('http://judge.test/problems/12?contest=9')).toEqual({
      id: 9,
      title: 'Weekly',
      problems: [{ problemId: 12, tag: 'A', title: 'Sum' }],
      scoreboard: true,
      reference: false,
      phase: ContestPhase.RUNNING,
      startsAt: '2026-12-14T09:00:00.000Z',
      endsAt: '2026-12-14T12:00:00.000Z',
      serverNow: '2026-12-14T10:00:00.000Z',
    });
  });

  it('hides the scoreboard of a contest that has not started, except from its managers', async () => {
    api.contest.get.mockResolvedValueOnce(contest({ phase: ContestPhase.PREPARING }));
    api.contest.get.mockResolvedValueOnce(contest({ phase: ContestPhase.PREPARING, canManage: true }));
    const [participant, manager] = [
      await navFor('http://judge.test/problems/12?contest=9'),
      await navFor('http://judge.test/problems/12?contest=9'),
    ];
    expect([participant?.scoreboard, manager?.scoreboard]).toEqual([false, true]);
  });

  it.each(['', '?contest=abc', '?contest=0'])('has no bar without a contest id (%s)', async (query) => {
    expect([await navFor(`http://judge.test/problems/12${query}`), api.contest.get.mock.calls.length]).toEqual([
      null,
      0,
    ]);
  });

  it('has no bar for a contest the viewer may not enter', async () => {
    api.contest.get.mockResolvedValue(contest({ canEnter: false }));
    expect(await navFor('http://judge.test/problems/12?contest=9')).toBeNull();
  });

  it('has no bar for a contest the API will not show, rather than failing the page', async () => {
    api.contest.get.mockRejectedValue(new ORPCError('NOT_FOUND'));
    expect(await navFor('http://judge.test/problems/12?contest=9')).toBeNull();
  });

  it('still fails on an unexpected error', async () => {
    api.contest.get.mockRejectedValue(new TypeError('bug'));
    await expect(navFor('http://judge.test/problems/12?contest=9')).rejects.toThrow('bug');
  });
});

describe('contestNavData', () => {
  it.each([
    ['a participant while it runs', {}, true],
    ['a participant once it ends', { phase: ContestPhase.ENDED }, false],
    ['a visitor who does not take part', { canEnter: false }, false],
    ['an administrator before it starts', { phase: ContestPhase.PREPARING, canManage: true }, true],
    ['an administrator when the contest does not allow it', { canManage: true, cppReference: false }, false],
  ])('offers the C++ reference to %s: %o → %s', (_, overrides, offered) => {
    const source = contest({ cppReference: true, ...overrides });
    expect(contestNavData(9, source, '2026-12-14T10:00:00.000Z').reference).toBe(offered);
  });
});
