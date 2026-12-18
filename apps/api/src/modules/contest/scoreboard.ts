import { ContestStyle, Language, Verdict } from '@yato/contract';
import { slotsOf, variantOf } from './variants.js';

/** A contest problem; problems sharing a tag are one slot's variants. */
export interface ScoreboardProblem {
  problemId: number;
  tag: string;
  /** Hidden from participants: counts as a variant, but scores nothing. */
  hidden?: boolean;
}
export interface ScoreboardUser {
  id: number;
  username: string;
  state: number;
  /** Picks the participant's variant of each slot; null until known. */
  host?: number | null;
}
export interface ScoreboardSubmission {
  id: number;
  userId: number;
  problemId: number;
  verdict: number;
  score: number;
  language: string;
  /** CPU time and peak memory the judge measured. */
  timeMs: number;
  memoryKb: number;
  createdAt: Date;
}
export interface ScoreboardContest {
  style: string;
  startAt: Date;
  penaltySec: number;
}
export interface ScoreboardCell {
  attempts: number;
  accepted: boolean;
  /** The first participant to solve the problem (an accepted submission). */
  firstBlood: boolean;
  score: number;
  /**
   * The submission the cell counts: the accepted one in ICPC, the first to
   * reach the cell's best score in IOI. `null` while nothing scored.
   */
  submissionId: number | null;
  /** Seconds from the contest start to that submission. */
  solvedSeconds: number | null;
}
/** The submission a cell counts, with what the tie-breaks need of it. */
interface Counted {
  submissionId: number;
  seconds: number;
  timeMs: number;
  memoryKb: number;
  language: string;
}
export interface ScoreboardRow {
  rank: number;
  user: { id: number; username: string };
  state: number;
  solved: number;
  /** ICPC: minutes to each accepted submission plus the penalty for earlier rejected ones. */
  penalty: number;
  score: number;
  /** Sum of the seconds from the contest start to each counted submission. */
  solveSeconds: number;
  /** Problems this row solved first. */
  firstBloods: number;
  /** Attempts with a verdict other than AC (compile and system errors are not attempts). */
  rejected: number;
  /** Summed CPU time and peak memory of the counted submissions. */
  runTimeMs: number;
  memoryKb: number;
  cells: ScoreboardCell[];
  /** Per problem; null where nothing counts. Internal to ranking. */
  counted: (Counted | null)[];
}
/** A column: one slot, with every problem it holds. */
export interface ScoreboardColumn {
  tag: string;
  problemIds: number[];
  attempts: number;
  accepted: number;
}
export interface Scoreboard {
  problems: ScoreboardColumn[];
  rows: ScoreboardRow[];
}

/** Verdicts that do not count as an attempt. */
const IGNORED = new Set<number>([Verdict.Q, Verdict.JUDGING, Verdict.CE, Verdict.JE, Verdict.SE]);

/** Last tie-break: solutions in C rank before C++, C++ before Java, Java before Python. */
const LANGUAGE_ORDER: Record<string, number> = {
  [Language.C]: 0,
  [Language.CLANG_C]: 0,
  [Language.CPP]: 1,
  [Language.CPP23]: 1,
  [Language.CLANG_CPP17]: 1,
  [Language.CLANG_CPP23]: 1,
  [Language.JAVA]: 2,
  [Language.JAVA25]: 2,
  [Language.PYTHON3]: 3,
  [Language.PYPY3]: 3,
};
const LANGUAGE_GROUPS = 4;

/** How many counted solutions a row has in each language group, C first. */
function languageCounts(row: ScoreboardRow): number[] {
  const counts = new Array<number>(LANGUAGE_GROUPS + 1).fill(0);
  for (const counted of row.counted) {
    if (!counted) continue;
    const group = LANGUAGE_ORDER[counted.language] ?? LANGUAGE_GROUPS;
    counts[group] = (counts[group] ?? 0) + 1;
  }
  return counts;
}

/** More solutions in C first; with as many, more in C++; then Java; then Python. */
function compareLanguages(a: ScoreboardRow, b: ScoreboardRow): number {
  const [countsA, countsB] = [languageCounts(a), languageCounts(b)];
  for (let group = 0; group < LANGUAGE_GROUPS; group++) {
    const difference = (countsB[group] ?? 0) - (countsA[group] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * Ranking order. First the contest's own measure — IOI: total score; ICPC:
 * problems solved, then penalty — and among rows still equal:
 *
 * 1. total solving time (less first),
 * 2. first bloods (more first),
 * 3. rejected attempts (fewer first),
 * 4. total run time, 5. total memory (less first),
 * 6. languages (C, then C++, then Java, then Python).
 */
function compare(style: string, a: ScoreboardRow, b: ScoreboardRow): number {
  const main = style === ContestStyle.IOI ? b.score - a.score : b.solved - a.solved || a.penalty - b.penalty;
  return (
    main ||
    a.solveSeconds - b.solveSeconds ||
    b.firstBloods - a.firstBloods ||
    a.rejected - b.rejected ||
    a.runTimeMs - b.runTimeMs ||
    a.memoryKb - b.memoryKb ||
    compareLanguages(a, b)
  );
}

/**
 * Builds a scoreboard from raw submissions (which must be ordered oldest
 * first). Shared by ICPC and IOI contests; only the ranking order differs.
 *
 * - Submissions after a user's first AC on a problem are ignored.
 * - ICPC penalty = minutes to AC + `penaltySec` per earlier rejected attempt.
 * - A cell's score is the best score among counted submissions; the cell
 *   counts the first submission that reached it.
 * - A slot (problems sharing a tag) is one column; each participant's cell
 *   counts only their own variant, and first to solve is per slot.
 * - Ties (equal on every criterion of `compare`) share a rank, and the next
 *   rank follows directly ("1, 1, 2"), as the legacy scoreboard did.
 */
export function buildScoreboard(
  contest: ScoreboardContest,
  problems: ScoreboardProblem[],
  users: ScoreboardUser[],
  submissions: ScoreboardSubmission[],
): Scoreboard {
  // One column per slot (tag) that participants can see some variant of.
  const slots = slotsOf(problems).filter((slot) => slot.variants.some((p) => !p.hidden));
  const totals = slots.map((slot) => ({
    tag: slot.tag,
    problemIds: slot.variants.map((p) => p.problemId),
    attempts: 0,
    accepted: 0,
  }));
  const rows = new Map(users.map((user) => [user.id, emptyRow(user, slots.length)]));
  // The column each participant's own problems count in: their variant of each slot.
  const columns = new Map(
    users.map((user) => {
      const own = new Map<number, number>();
      slots.forEach((slot, index) => {
        const variant = variantOf(slot.variants, user.host ?? null);
        if (variant && !variant.hidden) own.set(variant.problemId, index);
      });
      return [user.id, own];
    }),
  );
  const solvedSlots = new Set<number>();

  for (const submission of submissions) {
    const row = rows.get(submission.userId);
    const index = columns.get(submission.userId)?.get(submission.problemId);
    const cell = index === undefined ? undefined : row?.cells[index];
    const total = index === undefined ? undefined : totals[index];
    if (!row || index === undefined || !cell || !total || IGNORED.has(submission.verdict) || cell.accepted) continue;

    total.attempts++;
    const firstBlood = !solvedSlots.has(index);
    if (countAttempt(contest, row, cell, index, submission, firstBlood)) {
      solvedSlots.add(index);
      total.accepted++;
    }
  }

  for (const row of rows.values()) summarize(row);
  return { problems: totals, rows: ranked([...rows.values()], contest.style) };
}

function emptyRow(user: ScoreboardUser, problemCount: number): ScoreboardRow {
  return {
    rank: 0,
    user: { id: user.id, username: user.username },
    state: user.state,
    solved: 0,
    penalty: 0,
    score: 0,
    solveSeconds: 0,
    firstBloods: 0,
    rejected: 0,
    runTimeMs: 0,
    memoryKb: 0,
    cells: Array.from({ length: problemCount }, () => ({
      attempts: 0,
      accepted: false,
      firstBlood: false,
      score: 0,
      submissionId: null,
      solvedSeconds: null,
    })),
    counted: new Array<Counted | null>(problemCount).fill(null),
  };
}

/** Counts one attempt on a not yet solved cell; returns whether it solved it. */
function countAttempt(
  contest: ScoreboardContest,
  row: ScoreboardRow,
  cell: ScoreboardCell,
  index: number,
  submission: ScoreboardSubmission,
  firstBlood: boolean,
): boolean {
  const seconds = Math.max(0, Math.floor((submission.createdAt.getTime() - contest.startAt.getTime()) / 1000));
  const counted: Counted = {
    submissionId: submission.id,
    seconds,
    timeMs: submission.timeMs,
    memoryKb: submission.memoryKb,
    language: submission.language,
  };
  cell.attempts++;
  const accepted = submission.verdict === Verdict.AC;
  // ICPC counts the accepted submission; IOI the first to reach the best score.
  const counts = contest.style === ContestStyle.IOI ? submission.score > cell.score : accepted;
  if (counts) row.counted[index] = counted;
  cell.score = Math.max(cell.score, submission.score);
  if (!accepted) return false;

  cell.accepted = true;
  cell.firstBlood = firstBlood;
  row.solved++;
  row.penalty += Math.floor((seconds + (cell.attempts - 1) * contest.penaltySec) / 60);
  return true;
}

/** Fills in the row's totals and each cell's counted submission. */
function summarize(row: ScoreboardRow): void {
  row.cells.forEach((cell, index) => {
    const counted = row.counted[index];
    row.score += cell.score;
    row.rejected += cell.attempts - (cell.accepted ? 1 : 0);
    if (cell.firstBlood) row.firstBloods++;
    if (!counted) return;
    cell.submissionId = counted.submissionId;
    cell.solvedSeconds = counted.seconds;
    row.solveSeconds += counted.seconds;
    row.runTimeMs += counted.timeMs;
    row.memoryKb += counted.memoryKb;
  });
}

/** Sorts rows by the contest's rules and numbers them; ties share a rank. */
function ranked(rows: ScoreboardRow[], style: string): ScoreboardRow[] {
  const ordered = rows.sort((a, b) => compare(style, a, b) || a.user.id - b.user.id);
  ordered.forEach((row, index) => {
    const previous = ordered[index - 1];
    row.rank = !previous ? 1 : compare(style, previous, row) === 0 ? previous.rank : previous.rank + 1;
  });
  return ordered;
}
