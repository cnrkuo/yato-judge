import { type ResolvedSubtask, ScoreMode, Verdict } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { computeScore, overallVerdict, ScoreError } from './scoring.js';

const result = (ordinal: number, verdict: number) => ({ ordinal, verdict, score: verdict === Verdict.AC ? 1 : 0 });
const subtask = (name: string, points: number, ordinals: number[]): ResolvedSubtask => ({ name, points, ordinals });

describe('computeScore', () => {
  it('average: 100 × accepted / total', () => {
    const results = [result(0, Verdict.AC), result(1, Verdict.WA), result(2, Verdict.AC), result(3, Verdict.AC)];
    expect(computeScore(ScoreMode.AVERAGE, [], results)).toBe(75);
    expect(computeScore(ScoreMode.AVERAGE, [], [])).toBe(0);
  });

  it('group_min: a subtask scores only if every testcase in it passes', () => {
    const groups = [subtask('Small', 20, [0, 1]), subtask('Middle', 50, [2, 3]), subtask('Large', 30, [4])];
    const verdicts = [Verdict.AC, Verdict.AC, Verdict.AC, Verdict.WA, Verdict.AC];
    expect(
      computeScore(
        ScoreMode.GROUP_MIN,
        groups,
        verdicts.map((v, i) => result(i, v)),
      ),
    ).toBe(50);
    expect(
      computeScore(
        ScoreMode.GROUP_MIN,
        groups,
        verdicts.map((_, i) => result(i, Verdict.AC)),
      ),
    ).toBe(100);
  });

  it('group_min: uses partial checker scores and ignores testcases in no subtask', () => {
    const results = [
      { ordinal: 0, verdict: Verdict.AC, score: 1 },
      { ordinal: 1, verdict: Verdict.WA, score: 0.5 },
      { ordinal: 2, verdict: Verdict.WA, score: 0 },
    ];
    expect(computeScore(ScoreMode.GROUP_MIN, [subtask('First', 40, [0, 1])], results)).toBe(20);
  });

  it('group_min: a shared testcase can fail two subtasks at once', () => {
    const groups = [subtask('A', 50, [0, 1]), subtask('B', 50, [1, 2])];
    expect(
      computeScore(ScoreMode.GROUP_MIN, groups, [result(0, Verdict.AC), result(1, Verdict.WA), result(2, Verdict.AC)]),
    ).toBe(0);
  });

  it('rejects broken configurations', () => {
    expect(() => computeScore(ScoreMode.GROUP_MIN, [], [result(0, Verdict.AC)])).toThrow(ScoreError);
    expect(() => computeScore('nope', [], [])).toThrow(ScoreError);
  });
});

describe('overallVerdict', () => {
  it('is the worst testcase verdict', () => {
    expect(overallVerdict([{ verdict: Verdict.AC }, { verdict: Verdict.TLE }, { verdict: Verdict.WA }])).toBe(
      Verdict.TLE,
    );
    expect(overallVerdict([{ verdict: Verdict.AC }])).toBe(Verdict.AC);
  });
});
