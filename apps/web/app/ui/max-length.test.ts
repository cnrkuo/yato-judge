import { describe, expect, it } from 'vitest';
import { overflow } from './max-length';

/** An edit inserting `text` at `at`, replacing `removed` characters. */
const edit = (at: number, text: string, removed = 0) => ({ rangeOffset: at, rangeLength: removed, text });

describe('overflow', () => {
  it('cuts the end of what was just typed or pasted, keeping what fits', () => {
    // "abc" + pasted "12345" at the end, with room for 2 of them.
    expect(overflow([[edit(3, '12345')]], 3)).toEqual([{ offset: 5, length: 3 }]);
  });

  it('cuts inside the pasted text when it went in the middle', () => {
    // "abcdef", "XYZ" pasted over "cd" at offset 2: "abXYZef"; 1 too many.
    expect(overflow([[edit(2, 'XYZ', 2)]], 1)).toEqual([{ offset: 4, length: 1 }]);
  });

  it('follows text typed one character per edit, as Monaco reports a typed run', () => {
    // 20 characters typed after 1990, reported as 20 edits of one character; 10 too many.
    const events = Array.from({ length: 20 }, (_, i) => [edit(1990 + i, 'x')]);
    expect(overflow(events, 10)).toEqual([{ offset: 2000, length: 10 }]);
  });

  it('cuts only inserted text with several cursors, never the text between them', () => {
    // "a|b|c" with two cursors typing "x": "axbxc", 2 too many: both x go, the b stays.
    expect(overflow([[edit(2, 'x'), edit(1, 'x')]], 2)).toEqual([
      { offset: 3, length: 1 },
      { offset: 1, length: 1 },
    ]);
  });

  it('forgets inserted text that a later edit of the same batch deleted again', () => {
    // "ab" + "1234" at 2, then "23" deleted: "ab14"; 1 too many comes off the "14".
    expect(overflow([[edit(2, '1234')], [edit(3, '', 2)]], 1)).toEqual([{ offset: 3, length: 1 }]);
  });

  it('never cuts more than was inserted, even when the text was already too long', () => {
    expect(overflow([[edit(0, 'ab')]], 10)).toEqual([{ offset: 0, length: 2 }]);
  });

  it('cuts nothing when nothing is over', () => {
    expect(overflow([[edit(0, 'ab')]], 0)).toEqual([]);
  });
});
