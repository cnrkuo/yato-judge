import { type, type Type } from 'arktype';
import { Verdict } from './enums.js';

/** A subtask in a problem's package or editor: named, worth points, and selecting testcases by pattern. */
export const SubtaskSchema = type({
  name: type('string.trim').to('1 <= string <= 60'),
  points: 'number >= 0',
  testcases: 'string[]',
});

/** Subtasks whose names are unique within the problem. */
export const SubtasksSchema = SubtaskSchema.array().narrow(
  (subtasks, ctx) =>
    new Set(subtasks.map((subtask) => subtask.name)).size === subtasks.length ||
    ctx.mustBe('subtasks with unique names'),
) as unknown as Type<{ name: string; points: number; testcases: string[] }[]>;

/** A subtask once its patterns name concrete testcases. */
export const ResolvedSubtaskSchema = type({
  name: 'string',
  points: 'number',
  /** Zero-based testcase ordinals, ascending and without duplicates. */
  ordinals: 'number.integer[]',
});
export type ResolvedSubtask = typeof ResolvedSubtaskSchema.infer;

/** One subtask of a problem: a run of consecutive testcases judged together. */
export interface SubtaskRow {
  /** 1-based, in group order. */
  index: number;
  points: number;
  /** Zero-based ordinal of its first testcase. */
  first: number;
  /** Testcases the group spans. */
  count: number;
  /** Results present for its testcases. */
  done: number;
  /** points × min(score) over the present results; 0 when there are none. */
  earned: number;
  /** Worst verdict among the present results; null when there are none. */
  verdict: number | null;
}

/**
 * One row per group of `[[points, count], ...]`: consecutive runs of `count`
 * testcases, as `ScoreMode.GROUP_MIN` groups them. A group earns
 * `points × min(testcase score)`; results outside every group are ignored.
 */
export function subtaskBreakdown(
  groups: readonly (readonly [number, number])[],
  results: readonly { ordinal: number; verdict: number; score: number }[],
): SubtaskRow[] {
  const rows: SubtaskRow[] = [];
  let first = 0;
  for (const [points, count] of groups) {
    const members = results.filter((r) => r.ordinal >= first && r.ordinal < first + count);
    rows.push({
      index: rows.length + 1,
      points,
      first,
      count,
      done: members.length,
      earned: members.length === 0 ? 0 : points * Math.min(...members.map((r) => r.score)),
      verdict:
        members.length === 0 ? null : members.reduce((worst, r) => Math.max(worst, r.verdict), Verdict.AC as number),
    });
    first += count;
  }
  return rows;
}

/** The 1-based subtask a testcase ordinal belongs to, or null when no group covers it. */
export function subtaskOf(groups: readonly (readonly [number, number])[], ordinal: number): number | null {
  let first = 0;
  for (const [index, [, count]] of groups.entries()) {
    if (ordinal >= first && ordinal < first + count) return index + 1;
    first += count;
  }
  return null;
}
