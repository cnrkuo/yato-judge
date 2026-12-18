import { type Type, type } from 'arktype';
import { Verdict } from './enums.js';

/** Most subtasks one problem may have, which bounds resolution work per submission. */
export const MAX_SUBTASKS = 100;

/** Most patterns one subtask may name, which bounds resolution work per testcase. */
export const MAX_PATTERNS_PER_SUBTASK = 200;

/** Longest testcase-name pattern, which bounds the matcher's per-pattern work. */
export const MAX_PATTERN_LENGTH = 100;

/** A subtask in a problem's package or editor: named, worth points, and selecting testcases by pattern. */
export const SubtaskSchema = type({
  name: type('string.trim').to('1 <= string <= 60'),
  points: 'number >= 0',
  testcases: type(`string <= ${MAX_PATTERN_LENGTH}`).array().atMostLength(MAX_PATTERNS_PER_SUBTASK),
});

/** Subtasks whose names are unique within the problem. */
export const SubtasksSchema = SubtaskSchema.array()
  .atMostLength(MAX_SUBTASKS)
  .narrow(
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

/** One subtask of a problem, measured against a submission's results. */
export interface SubtaskRow {
  /** 1-based, in subtask order. */
  index: number;
  name: string;
  points: number;
  /** Zero-based testcase ordinals it selects, ascending. */
  ordinals: number[];
  /** Results present for its testcases. */
  done: number;
  /** points × min(score) over the present results; 0 when there are none. */
  earned: number;
  /** Worst verdict among the present results; null when there are none. */
  verdict: number | null;
}

/**
 * One row per resolved subtask. A subtask earns `points × min(testcase
 * score)`; results outside every subtask are ignored, and a subtask with no
 * testcases or no results earns nothing.
 */
export function subtaskBreakdown(
  subtasks: readonly ResolvedSubtask[],
  results: readonly { ordinal: number; verdict: number; score: number }[],
): SubtaskRow[] {
  return subtasks.map(({ name, points, ordinals }, index) => {
    const wanted = new Set(ordinals);
    const members = results.filter((result) => wanted.has(result.ordinal));
    return {
      index: index + 1,
      name,
      points,
      ordinals: [...ordinals],
      done: members.length,
      earned: members.length === 0 ? 0 : points * Math.min(...members.map((member) => member.score)),
      verdict:
        members.length === 0
          ? null
          : members.reduce((worst, member) => Math.max(worst, member.verdict), Verdict.AC as number),
    };
  });
}

/** Every subtask a testcase ordinal belongs to, by name, in subtask order. */
export function subtasksOf(subtasks: readonly ResolvedSubtask[], ordinal: number): string[] {
  return subtasks.filter((subtask) => subtask.ordinals.includes(ordinal)).map((subtask) => subtask.name);
}

/** Zero-based ordinals as 1-based numbers, runs of consecutive ones as ranges: `1–3, 7`. */
export function formatOrdinals(ordinals: readonly number[]): string {
  const sorted = [...ordinals].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let start = 0; start < sorted.length; ) {
    let end = start;
    while (end + 1 < sorted.length && sorted[end + 1] === (sorted[end] as number) + 1) end++;
    const first = (sorted[start] as number) + 1;
    const last = (sorted[end] as number) + 1;
    parts.push(first === last ? String(first) : `${first}–${last}`);
    start = end + 1;
  }
  return parts.join(', ');
}
