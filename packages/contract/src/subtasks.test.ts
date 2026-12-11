import { describe, expect, it } from 'vitest';
import { Verdict } from './enums.js';
import { subtaskBreakdown, subtaskOf } from './subtasks.js';

const result = (ordinal: number, score: number, verdict: Verdict = Verdict.AC) => ({ ordinal, verdict, score });

describe('subtaskBreakdown', () => {
  it('gives one row per group: its testcases, its worst verdict, and what it earned', () => {
    const results = [result(0, 1), result(1, 1), result(2, 1), result(3, 0.5, Verdict.WA), result(4, 1)];
    expect(
      subtaskBreakdown(
        [
          [30, 2],
          [70, 3],
        ],
        results,
      ),
    ).toEqual([
      { index: 1, points: 30, first: 0, count: 2, done: 2, earned: 30, verdict: Verdict.AC },
      { index: 2, points: 70, first: 2, count: 3, done: 3, earned: 35, verdict: Verdict.WA },
    ]);
  });

  it('earns nothing for a group with no results yet', () => {
    const rows = subtaskBreakdown(
      [
        [50, 2],
        [50, 2],
      ],
      [result(0, 1), result(1, 1)],
    );
    expect(rows[1]).toMatchObject({ done: 0, earned: 0, verdict: null });
  });

  it('ignores results outside every group', () => {
    const results = [result(0, 1), result(1, 1)];
    expect(subtaskBreakdown([[100, 2]], [...results, result(5, 0)])).toEqual(subtaskBreakdown([[100, 2]], results));
  });

  it('has no rows without groups', () => {
    expect(subtaskBreakdown([], [result(0, 1)])).toEqual([]);
  });
});

describe('subtaskOf', () => {
  it('numbers the groups from one, by the testcases they span', () => {
    expect(
      subtaskOf(
        [
          [30, 2],
          [70, 3],
        ],
        0,
      ),
    ).toBe(1);
    expect(
      subtaskOf(
        [
          [30, 2],
          [70, 3],
        ],
        1,
      ),
    ).toBe(1);
    expect(
      subtaskOf(
        [
          [30, 2],
          [70, 3],
        ],
        4,
      ),
    ).toBe(2);
  });

  it('is null for a testcase no group covers', () => {
    expect(
      subtaskOf(
        [
          [30, 2],
          [70, 3],
        ],
        5,
      ),
    ).toBeNull();
    expect(subtaskOf([], 0)).toBeNull();
  });
});
