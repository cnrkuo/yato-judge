#!/usr/bin/env node
/**
 * Unpacks the C++ reference, which contests may open to their participants,
 * into cppreference/dist, where the web server reads it:
 *
 *   pnpm --filter @yato/web cppreference:unpack
 *
 * The web image's build and `pnpm dev` run it; it does nothing when that
 * copy is complete already. Each file is stored gzip-compressed, the way
 * browsers receive it. See cppreference/README.md.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { TYPES } from '../app/lib/cpp-reference-types.ts';

const ARCHIVE = 'html-book-20250209.tar.xz';
const ARCHIVE_SHA256 = 'ac50671a1f52d7f0ab0911d14450eb35e8c2f812edd0e426b2cd1e3d9db91d6f';

/** Completes the last line of each page: the licence asks to be named, and for a note of what was changed. */
const LICENCE =
  ' Licensed under <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a> and GFDL; scripts and dead links removed.';
/** Stands above many examples, and does nothing without the book's scripts. */
const RUN_BUTTON =
  '<div class="t-example-live-link"><div class="coliru-btn coliru-btn-run-init">Run this code</div></div>';
/** Written last, with the archive's checksum: without it, a copy is not complete. */
const COMPLETE = '.sha256';
/** How many files are compressed at a time. */
const WORKERS = 8;

const run = promisify(execFile);
const compress = promisify(gzip);

/** A page of the book without its scripts and with its licence. Throws rather than leave a script in. */
export function cleanPage(html: string): string {
  const cleaned = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replaceAll(RUN_BUTTON, '')
    .replace(/(<li>Offline version retrieved [^<]*)(<\/li>)/, `$1${LICENCE}$2`);
  if (/<script/i.test(cleaned)) throw new Error('A script is left on the page');
  if (!cleaned.includes(LICENCE)) throw new Error('The page has no line to put the licence on');
  return cleaned;
}

/** A page whose links to pages the archive lacks are plain text. */
export function dropDeadLinks(html: string, page: string, files: ReadonlySet<string>): string {
  return html.replace(/(<a\b[^>]*?)\shref="([^"#?]+)[^"]*"/g, (link, before: string, address: string) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(address)) return link;
    const target = decodeURIComponent(address.replaceAll('&amp;', '&'));
    return files.has(posix.join(posix.dirname(page), target)) ? link : before;
  });
}

/** A stylesheet that names no font the archive lacks; the browser's own font follows each. */
export function dropMissingFonts(css: string, sheet: string, files: ReadonlySet<string>): string {
  return css.replace(/,\s*url\(\s*"([^"]+\.ttf)"\s*\)\s*format\("[^"]*"\)/g, (font, address: string) =>
    files.has(posix.join(posix.dirname(sheet), address)) ? font : '',
  );
}

async function extract(archive: string, into: string): Promise<void> {
  try {
    await run('tar', ['-xf', archive, '-C', into, 'reference']);
  } catch (error) {
    throw new Error(
      `Could not unpack ${archive}: tar and xz must be installed. With Docker Compose, rebuild the image: docker compose up --build`,
      { cause: error },
    );
  }
}

async function store(book: string, name: string, out: string, all: ReadonlySet<string>): Promise<void> {
  const file = await readFile(join(book, name));
  let body: string | Buffer = file;
  if (name.endsWith('.html')) {
    try {
      body = dropDeadLinks(cleanPage(file.toString()), name, all);
    } catch (error) {
      throw new Error(`Could not clean ${name}`, { cause: error });
    }
  }
  if (name.endsWith('.css')) body = dropMissingFonts(file.toString(), name, all);
  const target = join(out, `${name}.gz`);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, await compress(body, { level: 9 }));
}

/** Unpacks `archive` into `out`, if it is the file that has the checksum `sha256`. */
export async function unpackReference(archive: string, out: string, sha256: string): Promise<void> {
  const complete = await readFile(join(out, COMPLETE), 'utf8').catch(() => '');
  if (complete === sha256) return;
  const actual = createHash('sha256')
    .update(await readFile(archive))
    .digest('hex');
  if (actual !== sha256) throw new Error(`${archive} has the SHA-256 ${actual}, not ${sha256}`);

  await rm(out, { recursive: true, force: true });
  // Inside `out`, so the next run clears what an interrupted one leaves.
  const temporary = join(out, '.unpacking');
  await mkdir(temporary, { recursive: true });
  try {
    await extract(archive, temporary);
    const book = join(temporary, 'reference');
    const files = (await readdir(book, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile() && !/\.(js|php)$/.test(entry.name))
      .map((entry) => relative(book, join(entry.parentPath, entry.name)));
    const unknown = files.find((name) => !TYPES[extname(name)]);
    if (unknown)
      throw new Error(`The web server does not know the type of ${unknown}: add it to cpp-reference-types.ts`);
    const all = new Set(files);
    const work = async () => {
      for (let name = files.pop(); name !== undefined; name = files.pop()) await store(book, name, out, all);
    };
    await Promise.all(Array.from({ length: WORKERS }, work));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  await writeFile(join(out, COMPLETE), sha256);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const book = join(import.meta.dirname, '../cppreference');
  await unpackReference(join(book, ARCHIVE), join(book, 'dist'), ARCHIVE_SHA256);
}
