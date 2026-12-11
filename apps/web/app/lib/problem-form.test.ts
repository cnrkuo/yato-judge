import { AccessLevel } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { formatSubtasks, parseAccess, parseSubtasks } from './problem-form';

describe('parseSubtasks', () => {
  it('reads "<name> | <points> | <patterns>" one per line, ignoring blank lines', () => {
    expect(parseSubtasks('Small | 30 | s* sample\n\n  All | 70 | *  \n')).toEqual([
      { name: 'Small', points: 30, testcases: ['s*', 'sample'] },
      { name: 'All', points: 70, testcases: ['*'] },
    ]);
    expect(parseSubtasks('')).toEqual([]);
  });

  it('allows fractional points and keeps a subtask with no patterns, whose name and points are required', () => {
    expect(parseSubtasks('Empty | 12.5 |')).toEqual([{ name: 'Empty', points: 12.5, testcases: [] }]);
    for (const text of ['Small | x | s*', 'Small | -1 | s*', ' | 30 | s*', 'Small | 30', 'Small | 30 | s* | x']) {
      expect(parseSubtasks(text)).toBeNull();
    }
    expect(parseSubtasks(` ${'n'.repeat(61)} | 30 | s*`)).toBeNull();
  });

  it('round-trips through the editor text', () => {
    const text = 'Small | 30 | s* sample\nAll | 70 | *';
    expect(formatSubtasks(parseSubtasks(text) ?? [])).toBe(text);
  });
});

describe('parseAccess', () => {
  it('reads the offered levels and falls back to the most private one', () => {
    expect(parseAccess(String(AccessLevel.OPEN))).toBe(AccessLevel.OPEN);
    expect(parseAccess(String(AccessLevel.ADMIN))).toBe(AccessLevel.ADMIN);
    expect(parseAccess('42')).toBe(AccessLevel.HIDDEN);
    expect(parseAccess(null)).toBe(AccessLevel.HIDDEN);
  });
});
