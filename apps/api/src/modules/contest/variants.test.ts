import { describe, expect, it } from 'vitest';
import { repeatedTagWithoutLab, slotsOf, variantOf } from './variants.js';

const rows = [
  { problemId: 12, tag: 'A' },
  { problemId: 9, tag: 'B' },
  { problemId: 15, tag: 'A' },
];

describe('slotsOf', () => {
  it('groups problems by tag, in the order the tags first appear', () => {
    expect(slotsOf(rows)).toEqual([
      { tag: 'A', variants: [rows[0], rows[2]] },
      { tag: 'B', variants: [rows[1]] },
    ]);
  });
});

describe('variantOf', () => {
  it('gives even hosts the first of two problems and odd hosts the second', () => {
    expect(variantOf([12, 15], 36)).toBe(12);
    expect(variantOf([12, 15], 37)).toBe(15);
  });

  it('takes the host modulo the number of problems', () => {
    expect(variantOf([12, 15, 20], 7)).toBe(15);
    expect(variantOf([12, 15, 20], 0)).toBe(12);
  });

  it('follows the current list when variants are removed mid-exam', () => {
    expect(variantOf([12, 15], 5)).toBe(15);
  });

  it('gives a slot with one problem to everyone, host or not', () => {
    expect(variantOf([9], null)).toBe(9);
    expect(variantOf([9], 37)).toBe(9);
  });

  it('gives nothing of a slot with variants before the host is known', () => {
    expect(variantOf([12, 15], null)).toBeNull();
  });
});

describe('repeatedTagWithoutLab', () => {
  it('names a tag shared by several problems when there are no lab networks', () => {
    expect(repeatedTagWithoutLab(rows, [])).toBe('A');
  });

  it('accepts shared tags with lab networks, and unique tags without', () => {
    expect(repeatedTagWithoutLab(rows, ['10.1.5.0/24'])).toBeNull();
    expect(repeatedTagWithoutLab([rows[0], rows[1]], [])).toBeNull();
  });
});
