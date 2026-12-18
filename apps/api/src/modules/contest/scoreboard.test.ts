import { ContestStyle, Language, TeamState, Verdict } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { buildScoreboard, type ScoreboardSubmission } from './scoreboard.js';

const startAt = new Date('2026-01-01T00:00:00Z');
const at = (minutes: number) => new Date(startAt.getTime() + minutes * 60_000);
const problems = [
  { problemId: 10, tag: 'A' },
  { problemId: 20, tag: 'B' },
];
const users = [
  { id: 1, username: 'alice', state: TeamState.ACCEPTED },
  { id: 2, username: 'bob', state: TeamState.ACCEPTED },
  { id: 3, username: 'carol', state: TeamState.ACCEPTED },
];
let nextId = 1;
const sub = (
  userId: number,
  problemId: number,
  verdict: number,
  minute: number,
  score = 0,
  run: { timeMs?: number; memoryKb?: number; language?: string } = {},
): ScoreboardSubmission => ({
  id: nextId++,
  userId,
  problemId,
  verdict,
  score: verdict === Verdict.AC ? 100 : score,
  language: run.language ?? Language.CPP,
  timeMs: run.timeMs ?? 10,
  memoryKb: run.memoryKb ?? 1000,
  createdAt: at(minute),
});

describe('buildScoreboard (ICPC)', () => {
  const contest = { style: ContestStyle.ICPC, startAt, penaltySec: 1200 };
  const board = buildScoreboard(contest, problems, users, [
    sub(1, 10, Verdict.WA, 5),
    sub(2, 10, Verdict.AC, 7),
    sub(1, 10, Verdict.CE, 8), // compile errors are free
    sub(1, 10, Verdict.AC, 10),
    sub(1, 10, Verdict.WA, 11), // ignored: already accepted
    sub(1, 20, Verdict.AC, 30),
    sub(2, 20, Verdict.WA, 40),
    sub(9, 10, Verdict.AC, 1), // not a participant
  ]);
  const [first, second, third] = board.rows;

  it('ranks by solved count, then penalty', () => {
    expect(board.rows.map((r) => r.user.username)).toEqual(['alice', 'bob', 'carol']);
    expect(board.rows.map((r) => r.rank)).toEqual([1, 2, 3]);
    expect(first).toMatchObject({ solved: 2, penalty: 10 + 20 + 30 });
    expect(second).toMatchObject({ solved: 1, penalty: 7 });
    expect(third).toMatchObject({ solved: 0, penalty: 0 });
  });

  it('tracks attempts, the accepted submission, its time and first blood per cell', () => {
    expect(first!.cells[0]).toMatchObject({ attempts: 2, accepted: true, solvedSeconds: 600, firstBlood: false });
    expect(second!.cells[0]).toMatchObject({ attempts: 1, accepted: true, solvedSeconds: 420, firstBlood: true });
    expect(first!.cells[1]).toMatchObject({ firstBlood: true });
    expect(second!.cells[1]).toMatchObject({ attempts: 1, accepted: false, submissionId: null, solvedSeconds: null });
    // The cell links to the accepted submission, not to the rejected ones before it.
    expect(first!.cells[0]!.submissionId).not.toBeNull();
    expect(first!.cells[0]!.submissionId).not.toBe(second!.cells[0]!.submissionId);
  });

  it('aggregates per-problem totals', () => {
    expect(board.problems).toEqual([
      { tag: 'A', problemIds: [10], attempts: 3, accepted: 2 },
      { tag: 'B', problemIds: [20], attempts: 2, accepted: 1 },
    ]);
  });
});

describe('buildScoreboard (IOI)', () => {
  it('ranks by the sum of best scores and shares ranks on ties', () => {
    const contest = { style: ContestStyle.IOI, startAt, penaltySec: 0 };
    const board = buildScoreboard(contest, problems, users, [
      sub(1, 10, Verdict.WA, 1, 40),
      sub(1, 10, Verdict.WA, 2, 30), // a worse resubmission does not lower the score
      sub(2, 10, Verdict.WA, 3, 40),
      sub(3, 10, Verdict.AC, 4),
      sub(3, 20, Verdict.WA, 5, 20),
    ]);
    const more = buildScoreboard(
      contest,
      problems,
      [...users, { id: 4, username: 'dave', state: TeamState.ACCEPTED }],
      [sub(1, 10, Verdict.WA, 1, 40), sub(2, 10, Verdict.WA, 3, 40), sub(4, 10, Verdict.WA, 4, 10)],
    );
    // With equal scores, whoever reached them sooner ranks first.
    expect(more.rows.map((r) => [r.user.username, r.rank])).toEqual([
      ['alice', 1],
      ['bob', 2],
      ['dave', 3],
      ['carol', 4],
    ]);
    expect(board.rows.map((r) => [r.user.username, r.score, r.rank])).toEqual([
      ['carol', 120, 1],
      ['alice', 40, 2],
      ['bob', 40, 3],
    ]);
  });
});

describe('buildScoreboard: what a cell counts', () => {
  it('IOI counts the first submission that reached the best score', () => {
    const contest = { style: ContestStyle.IOI, startAt, penaltySec: 0 };
    const reached = sub(1, 10, Verdict.WA, 5, 60);
    const board = buildScoreboard(contest, problems, users, [
      sub(1, 10, Verdict.WA, 1, 30),
      reached,
      sub(1, 10, Verdict.WA, 9, 60), // the same score again does not move the time
    ]);
    const alice = board.rows.find((r) => r.user.id === 1)!;
    expect(alice.cells[0]).toMatchObject({ score: 60, submissionId: reached.id, solvedSeconds: 300 });
    expect(alice).toMatchObject({ solveSeconds: 300, runTimeMs: 10, memoryKb: 1000 });
  });
});

describe('buildScoreboard: ties', () => {
  const icpc = { style: ContestStyle.ICPC, startAt, penaltySec: 1200 };
  const ioi = { style: ContestStyle.IOI, startAt, penaltySec: 0 };
  const order = (board: ReturnType<typeof buildScoreboard>) =>
    board.rows.map((r) => [r.user.username, r.rank] as const);

  it('ICPC: equal solved and penalty rank by total solving time, to the second', () => {
    const board = buildScoreboard(icpc, problems, users.slice(0, 2), [
      { ...sub(1, 10, Verdict.AC, 5), createdAt: new Date(at(5).getTime() + 40_000) },
      { ...sub(2, 10, Verdict.AC, 5), createdAt: new Date(at(5).getTime() + 10_000) },
    ]);
    expect(board.rows.map((r) => r.penalty)).toEqual([5, 5]);
    expect(order(board)).toEqual([
      ['bob', 1],
      ['alice', 2],
    ]);
  });

  it('IOI: equal scores rank by total solving time', () => {
    const board = buildScoreboard(ioi, problems, users.slice(0, 2), [
      sub(1, 10, Verdict.AC, 30),
      sub(2, 10, Verdict.AC, 20),
    ]);
    expect(order(board)).toEqual([
      ['bob', 1],
      ['alice', 2],
    ]);
  });

  it('then by first solves (more first)', () => {
    // Both solve A and B at the same times; bob was first on both.
    const board = buildScoreboard(icpc, problems, users.slice(0, 2), [
      sub(2, 10, Verdict.AC, 5),
      sub(1, 10, Verdict.AC, 5),
      sub(2, 20, Verdict.AC, 9),
      sub(1, 20, Verdict.AC, 9),
    ]);
    expect(board.rows.map((r) => [r.user.username, r.firstBloods])).toEqual([
      ['bob', 2],
      ['alice', 0],
    ]);
    expect(order(board)[1]).toEqual(['alice', 2]);
  });

  it('then by rejected attempts (fewer first)', () => {
    // IOI, so earlier attempts cost no penalty: both reach 100 at minute 5 on
    // a problem first solved by carol; alice got there with one more try.
    const board = buildScoreboard(ioi, problems, users, [
      sub(3, 10, Verdict.AC, 1),
      sub(1, 10, Verdict.WA, 2, 50),
      sub(1, 10, Verdict.TLE, 3, 0),
      sub(2, 10, Verdict.WA, 4, 0),
      sub(1, 10, Verdict.AC, 5),
      sub(2, 10, Verdict.AC, 5),
    ]);
    expect(board.rows.map((r) => [r.user.username, r.rejected])).toEqual([
      ['carol', 0],
      ['bob', 1],
      ['alice', 2],
    ]);
    expect(order(board).map(([, rank]) => rank)).toEqual([1, 2, 3]);
  });

  it('then by total run time, then total memory', () => {
    // Different problems, so each row has one first solve.
    const byTime = buildScoreboard(icpc, problems, users.slice(0, 2), [
      sub(1, 10, Verdict.AC, 5, 0, { timeMs: 50 }),
      sub(2, 20, Verdict.AC, 5, 0, { timeMs: 40 }),
    ]);
    expect(order(byTime)).toEqual([
      ['bob', 1],
      ['alice', 2],
    ]);
    const byMemory = buildScoreboard(icpc, problems, users.slice(0, 2), [
      sub(1, 10, Verdict.AC, 5, 0, { memoryKb: 900 }),
      sub(2, 20, Verdict.AC, 5, 0, { memoryKb: 2000 }),
    ]);
    expect(order(byMemory)).toEqual([
      ['alice', 1],
      ['bob', 2],
    ]);
  });

  it('then by language: C before C++ before Python', () => {
    // A third problem so that each row has one first solve.
    const three = [...problems, { problemId: 30, tag: 'C' }];
    const board = buildScoreboard(icpc, three, users, [
      sub(1, 10, Verdict.AC, 5, 0, { language: Language.PYTHON3 }),
      sub(2, 20, Verdict.AC, 5, 0, { language: Language.CLANG_CPP23 }),
      sub(3, 30, Verdict.AC, 5, 0, { language: Language.C }),
    ]);
    expect(order(board)).toEqual([
      ['carol', 1],
      ['bob', 2],
      ['alice', 3],
    ]);
  });

  it('ranks Java between C++ and Python', () => {
    const three = [...problems, { problemId: 30, tag: 'C' }];
    const board = buildScoreboard(icpc, three, users, [
      sub(1, 10, Verdict.AC, 5, 0, { language: Language.PYTHON3 }),
      sub(2, 20, Verdict.AC, 5, 0, { language: Language.JAVA }),
      sub(3, 30, Verdict.AC, 5, 0, { language: Language.CPP }),
    ]);
    expect(order(board)).toEqual([
      ['carol', 1],
      ['bob', 2],
      ['alice', 3],
    ]);
  });

  it('ranks Java 25 the same as Java 21', () => {
    const three = [...problems, { problemId: 30, tag: 'C' }];
    const board = buildScoreboard(icpc, three, users, [
      sub(1, 10, Verdict.AC, 5, 0, { language: Language.PYTHON3 }),
      sub(2, 20, Verdict.AC, 5, 0, { language: Language.JAVA25 }),
      sub(3, 30, Verdict.AC, 5, 0, { language: Language.CPP }),
    ]);
    expect(order(board)).toEqual([
      ['carol', 1],
      ['bob', 2],
      ['alice', 3],
    ]);
  });

  it('ranks C the same whichever compiler built it', () => {
    const board = buildScoreboard(icpc, problems, users.slice(0, 2), [
      sub(1, 10, Verdict.AC, 5, 0, { language: Language.C }),
      sub(2, 20, Verdict.AC, 5, 0, { language: Language.CLANG_C }),
    ]);
    expect(order(board)).toEqual([
      ['alice', 1],
      ['bob', 1],
    ]);
  });

  it('ranks Python the same whichever interpreter ran it', () => {
    const board = buildScoreboard(icpc, problems, users.slice(0, 2), [
      sub(1, 10, Verdict.AC, 5, 0, { language: Language.PYTHON3 }),
      sub(2, 20, Verdict.AC, 5, 0, { language: Language.PYPY3 }),
    ]);
    expect(order(board)).toEqual([
      ['alice', 1],
      ['bob', 1],
    ]);
  });

  it('shares a rank only when every criterion is equal', () => {
    const board = buildScoreboard(icpc, problems, users.slice(0, 2), [
      sub(1, 10, Verdict.AC, 5),
      sub(2, 20, Verdict.AC, 5),
    ]);
    expect(order(board)).toEqual([
      ['alice', 1],
      ['bob', 1],
    ]);
  });
});

describe('buildScoreboard with variants', () => {
  const contest = { style: ContestStyle.ICPC, startAt, penaltySec: 1200 };
  // Slot A has two variants: even hosts get 10, odd hosts 11.
  const slots = [
    { problemId: 10, tag: 'A' },
    { problemId: 11, tag: 'A' },
    { problemId: 20, tag: 'B' },
  ];
  const seated = [
    { id: 1, username: 'even', state: TeamState.ACCEPTED, host: 36 },
    { id: 2, username: 'odd', state: TeamState.ACCEPTED, host: 37 },
    { id: 3, username: 'unseated', state: TeamState.ACCEPTED, host: null },
  ];

  it('has one column per slot, listing its variants', () => {
    const board = buildScoreboard(contest, slots, seated, []);
    expect(board.problems.map((p) => [p.tag, p.problemIds])).toEqual([
      ['A', [10, 11]],
      ['B', [20]],
    ]);
    expect(board.rows[0]?.cells).toHaveLength(2);
  });

  it("counts a participant's submissions to their own variant only", () => {
    const board = buildScoreboard(contest, slots, seated, [
      sub(1, 11, Verdict.AC, 5), // not even's variant
      sub(2, 11, Verdict.AC, 6),
      sub(3, 10, Verdict.AC, 7), // no allowed IP: the first variant
    ]);
    const cellsOf = (name: string) => board.rows.find((r) => r.user.username === name)?.cells[0];
    expect(cellsOf('even')).toMatchObject({ attempts: 0, accepted: false });
    expect(cellsOf('odd')).toMatchObject({ attempts: 1, accepted: true });
    expect(cellsOf('unseated')).toMatchObject({ attempts: 1, accepted: true });
    expect(board.problems[0]).toMatchObject({ attempts: 2, accepted: 2 });
  });

  it('gives first to solve per slot, across its variants', () => {
    const board = buildScoreboard(contest, slots, seated, [sub(2, 11, Verdict.AC, 5), sub(1, 10, Verdict.AC, 6)]);
    const cellsOf = (name: string) => board.rows.find((r) => r.user.username === name)?.cells[0];
    expect(cellsOf('odd')?.firstBlood).toBe(true);
    expect(cellsOf('even')?.firstBlood).toBe(false);
  });

  it('leaves the cell of a participant assigned a hidden variant empty, and drops slots that are all hidden', () => {
    const hidden = [
      { problemId: 10, tag: 'A' },
      { problemId: 11, tag: 'A', hidden: true },
      { problemId: 20, tag: 'B', hidden: true },
    ];
    const board = buildScoreboard(contest, hidden, seated, [sub(2, 11, Verdict.AC, 5), sub(1, 10, Verdict.AC, 6)]);
    expect(board.problems.map((p) => p.tag)).toEqual(['A']);
    const cellsOf = (name: string) => board.rows.find((r) => r.user.username === name)?.cells[0];
    expect(cellsOf('odd')).toMatchObject({ attempts: 0 });
    expect(cellsOf('even')).toMatchObject({ accepted: true });
  });
});
