import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';

/** The characters a WOFF2 font has, from its `cmap` table: https://www.w3.org/TR/WOFF2/ */
export function charactersOf(path: string): number[] {
  const file = readFileSync(path);
  // The table directory follows the 48 bytes of the header.
  let at = 48;
  const length = () => {
    let value = 0;
    for (;;) {
      const byte = file.readUInt8(at++);
      value = value * 128 + (byte & 127);
      if (byte < 128) return value;
    }
  };
  let end = 0;
  let cmap = 0;
  for (let left = file.readUInt16BE(12); left > 0; left--) {
    const flags = file.readUInt8(at++);
    // One of the 63 known tables ("cmap" is 0, "glyf" 10, "loca" 11), or a tag of its own.
    const table = flags & 63;
    if (table === 63) at += 4;
    const original = length();
    // A transformed table gives a second length, the stored one. For these two, version 3 means not transformed.
    const transformed = flags >> 6 !== (table === 10 || table === 11 ? 3 : 0);
    if (table === 0) cmap = end;
    end += transformed ? length() : original;
  }
  const tables = brotliDecompressSync(file.subarray(at, at + file.readUInt32BE(20)));
  const subtables = Array.from({ length: tables.readUInt16BE(cmap + 2) }, (_, i) => {
    const start = cmap + tables.readUInt32BE(cmap + 8 + i * 8);
    return { start, format: tables.readUInt16BE(start) };
  });
  const span = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, k) => first + k);
  // Format 12 lists all of Unicode, as groups of consecutive characters.
  const all = subtables.find(({ format }) => format === 12)?.start;
  if (all !== undefined) {
    return Array.from({ length: tables.readUInt32BE(all + 12) }, (_, group) =>
      span(tables.readUInt32BE(all + 16 + group * 12), tables.readUInt32BE(all + 20 + group * 12)),
    ).flat();
  }
  // Format 4, for fonts with nothing beyond U+FFFF, has four numbers per segment, in four lists.
  const basic = subtables.find(({ format }) => format === 4)?.start;
  if (basic === undefined) throw new Error(`${path} has no cmap subtable of format 4 or 12`);
  const size = tables.readUInt16BE(basic + 6);
  return Array.from({ length: size / 2 }, (_, segment) => {
    const at = (list: number) => basic + 14 + list * size + (list > 0 ? 2 : 0) + segment * 2;
    const first = tables.readUInt16BE(at(1));
    const delta = tables.readUInt16BE(at(2));
    const offset = tables.readUInt16BE(at(3));
    // Glyph 0 stands for a character the font does not have.
    const glyph = (point: number) =>
      offset === 0 ? (point + delta) % 65536 : tables.readUInt16BE(at(3) + offset + (point - first) * 2);
    return span(first, tables.readUInt16BE(at(0))).filter((point) => glyph(point) !== 0);
  }).flat();
}
