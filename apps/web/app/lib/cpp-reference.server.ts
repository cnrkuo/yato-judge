import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { MiddlewareHandler } from 'hono';
import { api, as } from './api.server';
import { TYPES } from './cpp-reference-types';

const ADDRESS = '/reference/';

/**
 * The file of the C++ reference at `pathname`, still gzip-compressed, or
 * nothing for an address that is not in the book. `root` is where
 * scripts/unpack-cppreference.ts put it, below the web server's directory.
 */
export async function referenceFile(
  pathname: string,
  root = 'cppreference/dist',
): Promise<{ body: Buffer<ArrayBuffer>; type: string } | undefined> {
  if (!pathname.startsWith(ADDRESS)) return undefined;
  try {
    const book = resolve(root);
    const path = resolve(book, decodeURIComponent(pathname.slice(ADDRESS.length)));
    const type = TYPES[extname(path)];
    if (!type || !path.startsWith(book + sep)) return undefined;
    return { body: await readFile(`${path}.gz`), type };
  } catch (error) {
    // An address that cannot be decoded or cannot name a file.
    const { code } = error as NodeJS.ErrnoException;
    if (error instanceof URIError || ['ERR_INVALID_ARG_VALUE', 'ENAMETOOLONG', 'ENOTDIR'].includes(code ?? '')) {
      return undefined;
    }
    // Unpacking writes this mark last: with it, the book is there and only this file is not.
    if (code !== 'ENOENT' || !existsSync(resolve(root, '.sha256'))) {
      console.error('The C++ reference is missing or cannot be read:', error);
    }
    return undefined;
  }
}

/**
 * Serves the C++ reference to those who may read it now, asking the API
 * before every file: an exam that ends closes the book at the next page.
 * Everything else passes on to the route, which says what is wrong.
 */
export function serveReference(root?: string): MiddlewareHandler {
  return async (c, next) => {
    const file = await referenceFile(new URL(c.req.url).pathname, root);
    if (!file) return next();
    try {
      await api.contest.checkReferenceAccess(undefined, await as(c.req.raw));
    } catch {
      return next();
    }
    return c.body(file.body, 200, {
      'Content-Type': file.type,
      'Content-Encoding': 'gzip',
      // A page must not outlive the permission to read it, not even in the
      // browser's cache. Styles and images give nothing away.
      'Cache-Control': file.type.startsWith('text/html') ? 'no-store' : 'private, max-age=86400',
    });
  };
}
