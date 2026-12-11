import { describe, expect, it } from 'vitest';
import { applyEdits } from './edits.ts';

describe('applyEdits', () => {
  it('rejects an ambiguous find, applies a unique one and rejects a missing one', () => {
    const result = applyEdits('a b a', [
      { find: 'a', replace: 'x' },
      { find: 'b', replace: 'y' },
      { find: 'z', replace: '' },
    ]);

    expect(result.text).toBe('a y a');
    expect(result.rejected).toEqual([
      { edit: { find: 'a', replace: 'x' }, reason: 'ambiguous' },
      { edit: { find: 'z', replace: '' }, reason: 'missing' },
    ]);
  });

  it('applies each edit to the result of the previous one', () => {
    expect(
      applyEdits('one', [
        { find: 'one', replace: 'two' },
        { find: 'two', replace: 'three' },
      ]).text,
    ).toBe('three');
  });

  it('rejects an empty find as ambiguous', () => {
    const result = applyEdits('a', [{ find: '', replace: 'x' }]);

    expect(result.text).toBe('a');
    expect(result.rejected).toEqual([{ edit: { find: '', replace: 'x' }, reason: 'ambiguous' }]);
  });
});
