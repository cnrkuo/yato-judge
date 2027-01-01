// @vitest-environment jsdom

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ContestPhase, ContestStyle, TeamState, UserLevel } from '@yato/contract';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from '~/ui';
import * as table from '~/ui/data-table.css';
import Scoreboard from './contest-scoreboard';

const api = vi.hoisted(() => ({ contest: { get: vi.fn(), scoreboard: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

type Cell = {
  attempts: number;
  accepted: boolean;
  score: number;
  solvedSeconds: number | null;
  submissionId: number | null;
  firstBlood: boolean;
};

const cell = (overrides: Partial<Cell> = {}): Cell => ({
  attempts: 0,
  accepted: false,
  score: 0,
  solvedSeconds: null,
  submissionId: null,
  firstBlood: false,
  ...overrides,
});

const row = (id: number, cells: Cell[], overrides: Record<string, unknown> = {}) => ({
  rank: id,
  user: { id, username: `user${id}` },
  state: TeamState.ACCEPTED,
  cells,
  solved: 0,
  penalty: 0,
  score: 0,
  solveSeconds: 0,
  firstBloods: 0,
  rejected: 0,
  runTimeMs: 0,
  memoryKb: 0,
  ...overrides,
});

const problem = { problemId: 12, tag: 'A', accepted: 1, attempts: 3, problemIds: [12] };

/** Contest 9's scoreboard with one problem, A, and these rows. */
async function board(
  rows: ReturnType<typeof row>[],
  {
    style = ContestStyle.ICPC,
    phase = ContestPhase.ENDED,
    frozen = false,
    viewer = null,
    serverNow = '2026-12-01T05:00:00.000Z',
  }: { style?: ContestStyle; phase?: ContestPhase; frozen?: boolean; viewer?: number | null; serverNow?: string } = {},
) {
  api.contest.get.mockResolvedValue({
    id: 9,
    title: 'Weekly',
    phase,
    freezeSec: 3600,
    canEnter: true,
    canManage: false,
    startAt: '2026-12-01T01:00:00.000Z',
    endAt: '2026-12-01T04:00:00.000Z',
    problems: [],
  });
  api.contest.scoreboard.mockResolvedValue({ style, frozen, problems: [problem], rows });
  await renderPage(
    () => <Scoreboard {...({ loaderData: { id: 9, serverNow } } as ComponentProps<typeof Scoreboard>)} />,
    {
      root: { user: viewer === null ? null : { id: viewer, username: `user${viewer}`, level: UserLevel.USER } },
    },
  );
  await screen.findByRole('table');
}

/** The cell of problem A in the row of `user<id>`. */
const cellOf = (id: number) => {
  const tr = screen.getByRole('link', { name: `user${id}` }).closest('tr');
  if (!tr) throw new Error(`no row for user${id}`);
  return within(tr).getAllByRole('cell').at(-1) as HTMLElement;
};

beforeEach(() => {
  api.contest.get.mockReset();
  api.contest.scoreboard.mockReset();
});

describe('contest scoreboard, ICPC', () => {
  it.each([
    ['solved at the first try', '+', cell({ attempts: 1, accepted: true, submissionId: 5, solvedSeconds: 600 })],
    ['solved at the third try', '+2', cell({ attempts: 3, accepted: true, submissionId: 5, solvedSeconds: 600 })],
    ['solved first of everyone', '[+]', cell({ attempts: 1, accepted: true, submissionId: 5, firstBlood: true })],
    ['rejected twice', '−2', cell({ attempts: 2 })],
    ['not tried', '·', cell()],
  ])('marks a problem %s as %s', async (_, mark, given) => {
    await board([row(1, [given])]);
    const shown = cellOf(1);
    expect(shown.querySelector('strong, span')?.textContent).toBe(mark);
  });

  it('shows when a problem was solved and links to the submission that counts', async () => {
    await board([row(1, [cell({ attempts: 1, accepted: true, submissionId: 5, solvedSeconds: 3725 })])]);
    const link = within(cellOf(1)).getByRole('link');
    expect([link.getAttribute('href'), link.textContent]).toEqual(['/submissions/5?contest=9', '+1:02']);
  });

  it('ranks by solved problems and penalty, with no score column', async () => {
    await board([row(1, [cell()])]);
    expect(['Solved', 'Penalty', 'Score'].map((name) => screen.queryByRole('columnheader', { name }) !== null)).toEqual(
      [true, true, false],
    );
  });
});

describe('contest scoreboard header', () => {
  it('Download CSV is a secondary header action', async () => {
    await board([row(1, [cell()])]);
    const header = screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement;
    const download = within(header).getByRole('button', { name: 'Download CSV' });
    expect([download.getAttribute('href'), download.hasAttribute('download'), download.className]).toEqual([
      '/contests/9/scoreboard.csv',
      true,
      css.button({ variant: 'secondary' }),
    ]);
  });
});

describe('contest scoreboard, IOI', () => {
  it('shows the best score, rounded to two decimals', async () => {
    await board([row(1, [cell({ attempts: 2, score: 33.3333, submissionId: 5, solvedSeconds: 60 })])], {
      style: ContestStyle.IOI,
    });
    expect(within(cellOf(1)).getByRole('link').querySelector('strong')?.textContent).toBe('33.33');
  });

  it('shows 0 for a problem tried without points', async () => {
    await board([row(1, [cell({ attempts: 2 })])], { style: ContestStyle.IOI });
    expect(cellOf(1).textContent).toBe('0');
  });

  it('ranks by score, with no penalty column', async () => {
    await board([row(1, [cell()])], { style: ContestStyle.IOI });
    expect(['Score', 'Penalty'].map((name) => screen.queryByRole('columnheader', { name }) !== null)).toEqual([
      true,
      false,
    ]);
  });
});

describe('contest scoreboard cells', () => {
  it.each([
    ['solved', cell({ attempts: 1, accepted: true, score: 100, submissionId: 5 }), css.toneFill.success],
    ['partly solved', cell({ attempts: 1, score: 40, submissionId: 5 }), css.toneFill.warning],
    ['failed so far', cell({ attempts: 1 }), css.toneFill.danger],
  ])('tint a problem %s', async (_, given, tone) => {
    await board([row(1, [given])], { style: ContestStyle.IOI });
    expect(cellOf(1).firstElementChild?.className).toContain(tone);
  });

  it('leave a problem not tried untinted', async () => {
    await board([row(1, [cell()])]);
    expect(
      Object.values(css.toneFill).some((tone) => cellOf(1).firstElementChild?.className.includes(tone) ?? false),
    ).toBe(false);
  });
});

describe('contest scoreboard page', () => {
  it("highlights the viewer's own row", async () => {
    await board([row(1, [cell()]), row(2, [cell()])], { viewer: 2 });
    const highlighted = screen
      .getAllByRole('row')
      .filter((tr) => tr.className.includes(table.rowHighlight))
      .map((tr) => within(tr).getAllByRole('link')[0]?.textContent);
    expect(highlighted).toEqual(['user2']);
  });

  it('marks unofficial participants', async () => {
    await board([row(1, [cell()], { state: TeamState.UNOFFICIAL })]);
    expect(screen.getByText('unofficial')).toBeTruthy();
  });

  it('marks only the hidden test accounts', async () => {
    await board([row(1, [cell()]), row(2, [cell()], { state: TeamState.HIDDEN })]);
    expect(screen.getByText('hidden').closest('tr')?.textContent).toContain('user2');
  });

  it.each([
    ['IOI', ContestStyle.IOI, true],
    ['ICPC', ContestStyle.ICPC, false],
  ])('shows the Time column of an %s board by default: %s', async (_, style, shown) => {
    await board([row(1, [cell()])], { style });
    expect(screen.queryByRole('columnheader', { name: /^Time/ }) !== null).toBe(shown);
  });

  it('says when the board is frozen', async () => {
    await board([row(1, [cell()])], { frozen: true });
    expect(screen.getByText(/The scoreboard is frozen/)).toBeTruthy();
  });

  it('says a running contest updates by itself', async () => {
    await board([row(1, [cell()])], { phase: ContestPhase.RUNNING });
    expect(screen.getByText(/updates automatically/)).toBeTruthy();
  });
});

describe('contest scoreboard replay', () => {
  // Contest 9 runs from 01:00 to 04:00: three hours, 10800 seconds.
  const replay = () => screen.getByRole('slider', { name: /Replay/ });
  const drag = (seconds: number) => fireEvent.change(replay(), { target: { value: String(seconds) } });
  /** The board at `elapsedSec`: user2 alone at 1:00:00, user1 alone at the end. */
  const replayed = (input: { elapsedSec?: number }) =>
    Promise.resolve({
      style: ContestStyle.ICPC,
      frozen: false,
      problems: [problem],
      rows: [input.elapsedSec === 3600 ? row(2, [cell()]) : row(1, [cell()])],
    });

  it('ScoreboardReplay_SliderMovedBack_ShowsTheBoardAtThatTime', async () => {
    await board([row(1, [cell()])]);
    api.contest.scoreboard.mockImplementation(replayed);
    drag(3600);
    expect(await screen.findByRole('link', { name: 'user2' })).toBeTruthy();
  });

  it('ScoreboardReplay_SliderBackAtTheEnd_ShowsTheFinalBoardAgain', async () => {
    await board([row(1, [cell()])]);
    api.contest.scoreboard.mockImplementation(replayed);
    drag(3600);
    await screen.findByRole('link', { name: 'user2' });
    drag(10800);
    expect(await screen.findByRole('link', { name: 'user1' })).toBeTruthy();
  });

  it('ScoreboardReplay_DraggedAcrossSeveralTimes_AsksOnlyForWhereItStops', async () => {
    await board([row(1, [cell()])]);
    api.contest.scoreboard.mockImplementation(replayed);
    for (const seconds of [600, 1200, 1800, 3600]) drag(seconds);
    await screen.findByRole('link', { name: 'user2' });
    const asked = api.contest.scoreboard.mock.calls.map(([input]) => input.elapsedSec).filter((t) => t !== undefined);
    expect(asked).toEqual([3600]);
  });

  it('ScoreboardReplay_WhileTheNextBoardLoads_KeepsShowingThePreviousOne', async () => {
    await board([row(1, [cell()])]);
    api.contest.scoreboard.mockImplementation(() => new Promise(() => {}));
    drag(3600);
    await waitFor(() =>
      expect(api.contest.scoreboard).toHaveBeenLastCalledWith({ id: 9, elapsedSec: 3600 }, expect.anything()),
    );
    expect(screen.getByRole('link', { name: 'user1' })).toBeTruthy();
  });

  it('ScoreboardReplay_SliderMoved_ReadsAsTheTimeAfterTheStart', async () => {
    await board([row(1, [cell()])]);
    drag(3660);
    expect(replay().getAttribute('aria-valuetext')).toBe('1:01:00 after the start');
  });

  it('ScoreboardReplay_RunningContest_EndsAtTheServerTime', async () => {
    await board([row(1, [cell()])], { phase: ContestPhase.RUNNING, serverNow: '2026-12-01T02:30:00.000Z' });
    expect(replay().getAttribute('max')).toBe('5400');
  });

  it('ScoreboardReplay_RunningContestReplayed_NoLongerSaysItUpdates', async () => {
    await board([row(1, [cell()])], { phase: ContestPhase.RUNNING, serverNow: '2026-12-01T02:30:00.000Z' });
    api.contest.scoreboard.mockImplementation(replayed);
    drag(3600);
    await screen.findByRole('link', { name: 'user2' });
    expect(screen.queryByText(/updates automatically/)).toBeNull();
  });

  it('ScoreboardReplay_BeforeTheStart_IsNotShown', async () => {
    await board([row(1, [cell()])], { phase: ContestPhase.PREPARING, serverNow: '2026-12-01T00:30:00.000Z' });
    expect(screen.queryByRole('slider')).toBeNull();
  });
});
