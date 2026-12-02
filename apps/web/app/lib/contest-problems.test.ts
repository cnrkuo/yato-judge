import { describe, expect, it } from 'vitest';
import { addProblemLine, nextSlot, readSlots, slotName } from './contest-problems';

describe('readSlots', () => {
  it('reads slots in the order they appear, skipping blank and malformed lines', () => {
    expect(readSlots('A 12\r\n\nB 15 readonly\nB 31\nnonsense\nc 9')).toEqual([
      { slot: 'A', problemIds: [12] },
      { slot: 'B', problemIds: [15, 31] },
      { slot: 'c', problemIds: [9] },
    ]);
  });
});

describe('nextSlot', () => {
  it('is the first capital letter not in use, whatever its case', () => {
    expect(nextSlot(['A', 'B', 'c'])).toBe('D');
    expect(nextSlot(['B'])).toBe('A');
  });

  it('is nothing once every letter is used', () => {
    expect(nextSlot([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'])).toBeNull();
  });
});

describe('addProblemLine', () => {
  it('puts the problem on a line of its own at the end', () => {
    expect(addProblemLine('A 12\n', 'B', 31)).toBe('A 12\nB 31');
    expect(addProblemLine('A 12', 'A', 7)).toBe('A 12\nA 7');
  });

  it('starts an empty list without a blank line', () => {
    expect(addProblemLine('', 'A', 5)).toBe('A 5');
    expect(addProblemLine('\n  \n', 'A', 5)).toBe('A 5');
  });
});

describe('slotName', () => {
  it('is how teachers say it: pA, pB', () => {
    expect(slotName('A')).toBe('pA');
    expect(slotName('P1')).toBe('pP1');
  });
});
