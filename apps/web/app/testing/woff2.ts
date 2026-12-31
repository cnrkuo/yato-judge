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
  // Of its subtables, format 12 lists all of Unicode, as groups of consecutive characters.
  for (let i = 0; i < tables.readUInt16BE(cmap + 2); i++) {
    const subtable = cmap + tables.readUInt32BE(cmap + 8 + i * 8);
    if (tables.readUInt16BE(subtable) !== 12) continue;
    return Array.from({ length: tables.readUInt32BE(subtable + 12) }, (_, group) => {
      const first = tables.readUInt32BE(subtable + 16 + group * 12);
      const last = tables.readUInt32BE(subtable + 20 + group * 12);
      return Array.from({ length: last - first + 1 }, (_, k) => first + k);
    }).flat();
  }
  throw new Error(`${path} has no cmap subtable of format 12`);
}
