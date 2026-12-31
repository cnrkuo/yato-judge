import { type } from 'arktype';
import { describe, expect, it } from 'vitest';
import { Verdict } from './enums.js';
import { SubtaskSchema, SubtasksSchema } from './subtask-schemas.js';
import {
  formatOrdinals,
  MAX_PATTERN_LENGTH,
  MAX_PATTERNS_PER_SUBTASK,
  MAX_SUBTASKS,
  matchesTestcase,
  type ResolvedSubtask,
  resolveSubtasks,
  subtaskBreakdown,
  subtasksOf,
} from './subtasks.js';

const result = (ordinal: number, score: number, verdict: Verdict = Verdict.AC) => ({ ordinal, verdict, score });
const subtask = (name: string, points: number, ordinals: number[]): ResolvedSubtask => ({ name, points, ordinals });

const subtaskInput = (name: string, points: number, patterns: string[]) => ({ name, points, testcases: patterns });

describe('SubtaskSchema', () => {
  it('accepts the limits themselves', () => {
    const patterns = Array.from({ length: MAX_PATTERNS_PER_SUBTASK }, () => 'a'.repeat(MAX_PATTERN_LENGTH));
    expect(SubtaskSchema(subtaskInput('A', 10, patterns))).not.toBeInstanceOf(type.errors);
    expect(
      SubtasksSchema(Array.from({ length: MAX_SUBTASKS }, (_, index) => subtaskInput(`S${index}`, 1, []))),
    ).not.toBeInstanceOf(type.errors);
  });

  it('refuses more than the allowed subtasks, patterns or pattern length', () => {
    expect(
      SubtasksSchema(Array.from({ length: MAX_SUBTASKS + 1 }, (_, index) => subtaskInput(`S${index}`, 1, []))),
    ).toBeInstanceOf(type.errors);
    expect(
      SubtaskSchema(
        subtaskInput(
          'A',
          10,
          Array.from({ length: MAX_PATTERNS_PER_SUBTASK + 1 }, () => '*'),
        ),
      ),
    ).toBeInstanceOf(type.errors);
    expect(SubtaskSchema(subtaskInput('A', 10, ['a'.repeat(MAX_PATTERN_LENGTH + 1)]))).toBeInstanceOf(type.errors);
  });
});

describe('subtaskBreakdown', () => {
  it('gives one row per subtask: its name, its testcases, its worst verdict, and what it earned', () => {
    const results = [result(0, 1), result(1, 1), result(2, 1), result(3, 0.5, Verdict.WA), result(4, 1)];
    expect(subtaskBreakdown([subtask('Small', 30, [0, 1]), subtask('Large', 70, [2, 3, 4])], results)).toEqual([
      { index: 1, name: 'Small', points: 30, ordinals: [0, 1], done: 2, earned: 30, verdict: Verdict.AC },
      { index: 2, name: 'Large', points: 70, ordinals: [2, 3, 4], done: 3, earned: 35, verdict: Verdict.WA },
    ]);
  });

  it('earns nothing for a subtask with no results yet, or with no testcases', () => {
    const rows = subtaskBreakdown([subtask('A', 50, [0, 1]), subtask('Empty', 50, [])], [result(0, 1), result(1, 1)]);
    expect(rows[1]).toMatchObject({ done: 0, earned: 0, verdict: null });
  });

  it('ignores results outside every subtask', () => {
    const results = [result(0, 1), result(1, 1)];
    expect(subtaskBreakdown([subtask('All', 100, [0, 1])], [...results, result(5, 0)])).toEqual(
      subtaskBreakdown([subtask('All', 100, [0, 1])], results),
    );
  });

  it('has no rows without subtasks', () => {
    expect(subtaskBreakdown([], [result(0, 1)])).toEqual([]);
  });
});

describe('subtasksOf', () => {
  it('names every subtask a testcase belongs to, in order', () => {
    const subtasks = [subtask('A', 50, [0, 1]), subtask('B', 50, [1, 2]), subtask('C', 50, [])];
    expect([
      subtasksOf(subtasks, 0),
      subtasksOf(subtasks, 1),
      subtasksOf(subtasks, 2),
      subtasksOf(subtasks, 3),
    ]).toEqual([['A'], ['A', 'B'], ['B'], []]);
  });
});

describe('formatOrdinals', () => {
  it('writes runs of consecutive testcases as ranges, and the rest on their own', () => {
    expect(formatOrdinals([0, 1, 2, 6])).toBe('1–3, 7');
    expect(formatOrdinals([3])).toBe('4');
    expect(formatOrdinals([])).toBe('');
  });
});

describe('matchesTestcase', () => {
  it('lets * match any run of characters, and everything else match literally', () => {
    expect(matchesTestcase('small-*', 'small-03')).toBe(true);
    expect(matchesTestcase('small-*', 'big-01')).toBe(false);
    expect(matchesTestcase('*', '')).toBe(true);
    expect(matchesTestcase('a.b', 'axb')).toBe(false);
    expect(matchesTestcase('a.b', 'a.b')).toBe(true);
    expect(matchesTestcase('1', '10')).toBe(false);
  });

  it('accepts leading, trailing and repeated stars', () => {
    expect(matchesTestcase('*03', 'small-03')).toBe(true);
    expect(matchesTestcase('small-*', 'small-')).toBe(true);
    expect(matchesTestcase('*small*03*', 'small-03')).toBe(true);
    expect(matchesTestcase('a**b', 'ab')).toBe(true);
    expect(matchesTestcase('a**b', 'axxb')).toBe(true);
    expect(matchesTestcase('*', 'anything')).toBe(true);
    expect(matchesTestcase('*', '')).toBe(true);
  });

  it('matches the empty pattern only against the empty name', () => {
    expect(matchesTestcase('', '')).toBe(true);
    expect(matchesTestcase('', 'a')).toBe(false);
    expect(matchesTestcase('*', '')).toBe(true);
  });

  it('treats regex metacharacters in names literally', () => {
    expect(matchesTestcase('a+b', 'a+b')).toBe(true);
    expect(matchesTestcase('a+b', 'aab')).toBe(false);
    expect(matchesTestcase('(1)', '(1)')).toBe(true);
    expect(matchesTestcase('(1)', '1')).toBe(false);
    expect(matchesTestcase('a[0]', 'a[0]')).toBe(true);
  });

  it('rejects a pathological pattern against a long name without backtracking', () => {
    const pattern = `${'a*'.repeat(30)}b`;
    const name = 'a'.repeat(5000);
    const started = Date.now();
    expect(matchesTestcase(pattern, name)).toBe(false);
    expect(Date.now() - started).toBeLessThan(250);
  });
});

describe('resolveSubtasks', () => {
  it('turns patterns into ascending, unique testcase ordinals', () => {
    expect(
      resolveSubtasks(
        [{ name: 'S', points: 30, testcases: ['s*', 'sample'] }],
        [
          { name: 'sample', ordinal: 0 },
          { name: 's1', ordinal: 1 },
          { name: 'big', ordinal: 2 },
        ],
      ),
    ).toEqual([{ name: 'S', points: 30, ordinals: [0, 1] }]);
  });

  it('keeps overlapping subtasks and the points of an empty one', () => {
    const resolved: ResolvedSubtask[] = resolveSubtasks(
      [
        { name: 'A', points: 50, testcases: ['*'] },
        { name: 'B', points: 50, testcases: ['b'] },
        { name: 'C', points: 10, testcases: ['missing'] },
      ],
      [
        { name: 'a', ordinal: 0 },
        { name: 'b', ordinal: 2 },
      ],
    );
    expect(resolved).toEqual([
      { name: 'A', points: 50, ordinals: [0, 2] },
      { name: 'B', points: 50, ordinals: [2] },
      { name: 'C', points: 10, ordinals: [] },
    ]);
  });
});
