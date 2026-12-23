import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanPage, unpackReference } from './unpack-cppreference';

/** A page as the book has them: scripts in its head, and the line with its date at the end. */
const page = (body = '') =>
  `<html><head><script src="../common/startup_scripts.js"></script><script>if(window.mw){
mw.config.set({});
}</script></head><body>${body}<ul><li><a href="https://en.cppreference.com/w/">Online version</a></li><li>Offline version retrieved 2025-02-09 16:39.</li></ul></body></html>`;

describe('cleanPage', () => {
  it('removes every script and keeps the text', () => {
    const cleaned = cleanPage(page('<p>text</p><script async src="https://x.test/gtag.js"></script>'));
    expect(cleaned).not.toMatch(/<script/i);
    expect(cleaned).toContain('<p>text</p>');
  });

  it('removes the buttons that only worked with a script', () => {
    const button =
      '<div class="t-example-live-link"><div class="coliru-btn coliru-btn-run-init">Run this code</div></div>';
    expect(cleanPage(page(`${button}<p>first</p>${button}`))).not.toContain('Run this code');
  });

  it('names the licence and the change after the date', () => {
    expect(cleanPage(page())).toContain(
      '<li>Offline version retrieved 2025-02-09 16:39. Licensed under <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a> and GFDL; scripts and dead links removed.</li>',
    );
  });

  it.each([
    ['a script it cannot remove', page('<script>')],
    ['no line to put the licence on', '<html></html>'],
  ])('refuses a page with %s', (_, html) => {
    expect(() => cleanPage(html)).toThrow();
  });
});

describe('unpackReference', () => {
  let dir: string;
  let archive: string;
  let out: string;

  const checksum = () => createHash('sha256').update(readFileSync(archive)).digest('hex');
  const stored = () =>
    readdirSync(out, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(out, join(entry.parentPath, entry.name)))
      .sort();
  const read = (name: string) => gunzipSync(readFileSync(join(out, name))).toString();

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'unpack-test-'));
    out = join(dir, 'dist');
    for (const [name, text] of Object.entries({
      'en/index.html': page('<p>front page</p>'),
      'common/site_modules.css': 'body{margin:0}',
      'common/startup_scripts.js': 'startUp()',
      'common/opensearch_desc.php': '<?xml version="1.0"?>',
    })) {
      const path = join(dir, 'reference', name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
    // gzip, not xz: tar recognises both, and the tests then run where xz is not installed.
    archive = join(dir, 'book.tar.gz');
    execFileSync('tar', ['-czf', archive, '-C', dir, 'reference']);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true });
  });

  it('stores pages and styles compressed, the pages cleaned, and no script file', async () => {
    await unpackReference(archive, out, checksum());
    expect(stored()).toEqual(['.sha256', 'common/site_modules.css.gz', 'en/index.html.gz']);
    expect(read('common/site_modules.css.gz')).toBe('body{margin:0}');
    expect(read('en/index.html.gz')).toContain('<p>front page</p>');
    expect(read('en/index.html.gz')).not.toContain('<script');
  });

  it('refuses an archive with another checksum and writes nothing', async () => {
    await expect(unpackReference(archive, out, 'a'.repeat(64))).rejects.toThrow(/SHA-256/);
    expect(existsSync(out)).toBe(false);
  });

  it('starts over after an interrupted run', async () => {
    mkdirSync(join(out, 'en'), { recursive: true });
    writeFileSync(join(out, 'en/half-written.html.gz'), '');
    await unpackReference(archive, out, checksum());
    expect(stored()).toEqual(['.sha256', 'common/site_modules.css.gz', 'en/index.html.gz']);
  });

  it('leaves a finished copy alone', async () => {
    await unpackReference(archive, out, checksum());
    writeFileSync(join(out, 'en/index.html.gz'), 'still here');
    await unpackReference(archive, out, checksum());
    expect(readFileSync(join(out, 'en/index.html.gz'), 'utf8')).toBe('still here');
  });

  it('says what to install when the archive does not open, and leaves no finished copy', async () => {
    writeFileSync(archive, 'not an archive');
    await expect(unpackReference(archive, out, checksum())).rejects.toThrow(/tar and xz must be installed/);
    expect(existsSync(join(out, '.sha256'))).toBe(false);
  });
});
