import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { precompress } from './react-router.config';

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'precompress-'));
});
afterEach(() => rm(directory, { recursive: true }));

const script = 'export const answer = 42;\n'.repeat(100);

describe('precompress', () => {
  it('writes a Brotli and a gzip copy of a script, in any folder, and keeps the script', async () => {
    await mkdir(join(directory, 'assets'));
    const path = join(directory, 'assets', 'entry.js');
    await writeFile(path, script);
    await precompress(directory);
    expect([
      brotliDecompressSync(await readFile(`${path}.br`)).toString(),
      gunzipSync(await readFile(`${path}.gz`)).toString(),
      await readFile(path, 'utf8'),
    ]).toEqual([script, script, script]);
  });

  it('leaves alone what would not get smaller: compressed formats and tiny files', async () => {
    await writeFile(join(directory, 'latin.woff2'), script);
    await writeFile(join(directory, 'icon.png'), script);
    await writeFile(join(directory, 'tiny.js'), 'export {};');
    await precompress(directory);
    expect((await readdir(directory)).sort()).toEqual(['icon.png', 'latin.woff2', 'tiny.js']);
  });
});
