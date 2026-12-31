import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { Config } from '@react-router/dev/config';

const COMPRESSIBLE = /\.(?:js|mjs|css|svg|json|wasm|ttf|html|txt)$/;

/**
 * Writes compressed copies next to the files browsers load, which the server
 * sends as they are (`precompressed` in app/server.ts). Done once, this can
 * use the strongest setting, which is far too slow to repeat for each
 * request. Browsers take Brotli only over HTTPS; a lab without it gets gzip.
 */
export async function precompress(directory: string): Promise<void> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile() && COMPRESSIBLE.test(entry.name));
  await Promise.all(
    files.map(async (file) => {
      const path = join(file.parentPath, file.name);
      const content = await readFile(path);
      if (content.length < 1024) return;
      const size = { [constants.BROTLI_PARAM_SIZE_HINT]: content.length };
      await Promise.all([
        promisify(brotliCompress)(content, { params: size }).then((copy) => writeFile(`${path}.br`, copy)),
        promisify(gzip)(content, { level: 9 }).then((copy) => writeFile(`${path}.gz`, copy)),
      ]);
    }),
  );
}

export default {
  future: { unstable_optimizeDeps: true },
  ssr: true,
  buildEnd: ({ reactRouterConfig }) => precompress(join(reactRouterConfig.buildDirectory, 'client')),
} satisfies Config;
