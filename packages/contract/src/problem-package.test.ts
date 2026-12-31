import { type } from 'arktype';
import { describe, expect, it } from 'vitest';
import { ProblemManifestSchema } from './problem-package.js';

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
