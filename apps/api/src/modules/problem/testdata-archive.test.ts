import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readTestdataArchive } from './testdata-archive.js';

const text = (data: Uint8Array) => new TextDecoder().decode(data);

/** A zip whose one entry declares 1 byte but inflates to `size` bytes. */
function lyingArchive(name: string, size: number): Uint8Array {
  const bytes = zipSync({ [name]: new Uint8Array(size) }, { level: 9 });
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(22, 1, true);
  let eocd = bytes.length - 22;
  while (view.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const directory = view.getUint32(eocd + 16, true);
  view.setUint32(directory + 24, 1, true);
  return bytes;
}

describe('readTestdataArchive', () => {
  it('pairs inputs with answers in natural order and ignores the rest', () => {
    const archive = zipSync({
      '10.in': strToU8('ten'),
      '10.ans': strToU8('TEN'),
      '2.in': strToU8('two'),
      '2.out': strToU8('TWO'),
      'sub/1.in': strToU8('one'),
      'sub/1.ans': strToU8('ONE'),
      'sub/1.out': strToU8('ignored: .ans wins'),
      'orphan.in': strToU8('no answer'),
      'README.md': strToU8('notes'),
    });
    const cases = readTestdataArchive(archive, 1 << 20);
    expect(cases.map((c) => [c.name, text(c.input), text(c.output)])).toEqual([
      ['1', 'one', 'ONE'],
      ['2', 'two', 'TWO'],
      ['10', 'ten', 'TEN'],
    ]);
  });

  it('rejects non-zip uploads and oversized archives', () => {
    expect(() => readTestdataArchive(strToU8('not a zip'), 1 << 20)).toThrow(
      'The uploaded file is not a valid zip archive',
    );
    const big = zipSync({ '1.in': new Uint8Array(4096), '1.ans': new Uint8Array(1) });
    expect(() => readTestdataArchive(big, 1024)).toThrow(/too large/);
  });

  it('rejects an archive whose entry inflates past the budget despite declaring a tiny size', () => {
    expect(() => readTestdataArchive(lyingArchive('1.in', 1 << 20), 1024)).toThrow(
      'Testdata archive is too large when extracted',
    );
  });

  it('rejects an archive with more than 10000 entries', () => {
    const many = zipSync(Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [`f${i}.txt`, new Uint8Array()])));
    expect(() => readTestdataArchive(many, 1e8)).toThrow('The archive has too many files');
  });
});
