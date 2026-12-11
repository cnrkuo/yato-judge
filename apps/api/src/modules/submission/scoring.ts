import { type ResolvedSubtask, ScoreMode, subtaskBreakdown, Verdict } from '@yato/contract';

export interface ScoredResult {
  /** Zero-based testcase position. */
  ordinal: number;
  verdict: number;
  /** Awarded fraction of this testcase's score, 0..1. */
  score: number;
}

export class ScoreError extends Error {}

/** 100 × accepted / total. */
function average(results: ScoredResult[]): number {
  if (results.length === 0) return 0;
  const accepted = results.filter((r) => r.verdict === Verdict.AC).length;
  return (100 * accepted) / results.length;
}

/**
 * Subtask scoring. Each subtask earns `points × min(testcase score)` over the
 * testcases it selects; results outside every subtask are ignored, and a
 * subtask with no results earns nothing.
 */
function groupMin(subtasks: readonly ResolvedSubtask[], results: ScoredResult[]): number {
  if (subtasks.length === 0) throw new ScoreError('Subtask scoring is on, but this problem has no subtasks');
  return subtaskBreakdown(subtasks, results).reduce((total, row) => total + row.earned, 0);
}

export function computeScore(mode: string, subtasks: readonly ResolvedSubtask[], results: ScoredResult[]): number {
  switch (mode) {
    case ScoreMode.AVERAGE:
      return average(results);
    case ScoreMode.GROUP_MIN:
      return groupMin(subtasks, results);
    default:
      throw new ScoreError(`Unknown score mode "${mode}"`);
  }
}

/** A submission's verdict is the worst (numerically largest) testcase verdict. */
export function overallVerdict(results: { verdict: number }[]): number {
  return results.reduce((worst, r) => Math.max(worst, r.verdict), Verdict.AC as number);
}
