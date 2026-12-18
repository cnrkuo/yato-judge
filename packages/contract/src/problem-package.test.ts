import { type } from 'arktype';
import { describe, expect, it } from 'vitest';
import { matchesTestcase, ProblemManifestSchema, type ResolvedSubtask, resolveSubtasks } from './problem-package.js';

describe('ProblemManifestSchema', () => {
  it('fills every default of a minimal manifest', () => {
    expect(ProblemManifestSchema({ format: 'yato/1', title: 'A' })).toEqual({
      format: 'yato/1',
      title: 'A',
      tags: [],
      time_limit_ms: 1000,
      memory_limit_mb: 256,
      strict_output: true,
      statement_pdf: null,
      visibility: { statement: 'hidden', source_code: 'hidden' },
      submit_open: false,
      scoring: 'per-testcase',
      subtasks: [],
    });
  });

  it('keeps the visibility words, which the API maps to access levels', () => {
    expect(
      ProblemManifestSchema({
        format: 'yato/1',
        title: 'A',
        visibility: { statement: 'open', source_code: 'open' },
      }),
    ).toMatchObject({ visibility: { statement: 'open', source_code: 'open' } });
  });

  it('refuses another format, an empty subtask list, duplicate names, and values out of range', () => {
    expect(ProblemManifestSchema({ format: 'yato/2', title: 'A' })).toBeInstanceOf(type.errors);
    expect(ProblemManifestSchema({ format: 'yato/1', title: 'A', scoring: 'subtasks', subtasks: [] })).toBeInstanceOf(
      type.errors,
    );
    expect(
      ProblemManifestSchema({
        format: 'yato/1',
        title: 'A',
        scoring: 'subtasks',
        subtasks: [
          { name: 'A', points: 10, testcases: ['*'] },
          { name: 'A', points: 20, testcases: ['*'] },
        ],
      }),
    ).toBeInstanceOf(type.errors);
    expect(ProblemManifestSchema({ format: 'yato/1', title: 'A', time_limit_ms: 50 })).toBeInstanceOf(type.errors);
    expect(ProblemManifestSchema({ format: 'yato/1', title: 'A', statement_pdf: 'x.png' })).toBeInstanceOf(type.errors);
  });

  it('accepts subtask scoring together with named patterns, trimmed names and no negative points', () => {
    expect(
      ProblemManifestSchema({
        format: 'yato/1',
        title: 'A',
        scoring: 'subtasks',
        subtasks: [{ name: '  Small inputs  ', points: 30, testcases: ['small-*', 'sample'] }],
      }),
    ).toMatchObject({ subtasks: [{ name: 'Small inputs', points: 30, testcases: ['small-*', 'sample'] }] });
    expect(
      ProblemManifestSchema({
        format: 'yato/1',
        title: 'A',
        scoring: 'subtasks',
        subtasks: [{ name: 'A', points: -1, testcases: ['*'] }],
      }),
    ).toBeInstanceOf(type.errors);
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
