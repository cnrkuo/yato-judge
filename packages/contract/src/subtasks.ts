import { Verdict } from './enums.js';
import type { ResolvedSubtaskSchema } from './subtask-schemas.js';

/** Most subtasks one problem may have, which bounds resolution work per submission. */
export const MAX_SUBTASKS = 100;

/** Most patterns one subtask may name, which bounds resolution work per testcase. */
export const MAX_PATTERNS_PER_SUBTASK = 200;

/** Longest testcase-name pattern, which bounds the matcher's per-pattern work. */
export const MAX_PATTERN_LENGTH = 100;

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

/**
 * Whether a testcase name matches a pattern: `*` matches any run of
 * characters and everything else matches literally, `.` included.
 *
 * This walks the strings with two pointers instead of building a regular
 * expression: a pattern with many stars makes a backtracking regular
 * expression take polynomial time, which would stall the API and editor.
 */
export function matchesTestcase(pattern: string, name: string): boolean {
  let p = 0;
  let n = 0;
  let star = -1;
  let mark = 0;
  while (n < name.length) {
    if (pattern[p] === '*') {
      star = p++;
      mark = n;
    } else if (p < pattern.length && pattern[p] === name[n]) {
      p++;
      n++;
    } else if (star >= 0) {
      p = star + 1;
      n = ++mark;
    } else {
      return false;
    }
  }
  while (pattern[p] === '*') p++;
  return p === pattern.length;
}

/**
 * Each subtask's matching testcase ordinals, ascending, without duplicates.
 * Testcases may belong to several subtasks; a subtask whose patterns match
 * nothing keeps an empty list and earns nothing.
 */
export function resolveSubtasks(
  subtasks: readonly { name: string; points: number; testcases: readonly string[] }[],
  testcases: readonly { name: string; ordinal: number }[],
): ResolvedSubtask[] {
  return subtasks.map(({ name, points, testcases: patterns }) => {
    const ordinals = testcases
      .filter((testcase) => patterns.some((pattern) => matchesTestcase(pattern, testcase.name)))
      .map((testcase) => testcase.ordinal);
    return { name, points, ordinals: [...new Set(ordinals)].sort((a, b) => a - b) };
  });
}
