import { Unzip, UnzipInflate } from 'fflate';
import { BadRequestError } from '../../common/errors.js';

const INVALID_ZIP = 'The uploaded file is not a valid zip archive';
const TOO_MANY_FILES = 'The archive has too many files';
/** More files than any genuine testdata or package upload carries. */
export const MAX_ZIP_ENTRIES = 10_000;
/** Kept small so fflate's per-entry recursion inside one push stays well within the call stack. */
const PUSH_CHUNK_BYTES = 16 * 1024;

/** The file count in the end-of-central-directory record, or throws when there is none. */
function declaredEntries(archive: Uint8Array): number {
  if (archive.length < 22) throw new BadRequestError(INVALID_ZIP);
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const stop = Math.max(0, archive.length - 22 - 0xffff);
  for (let offset = archive.length - 22; offset >= stop; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) return view.getUint16(offset + 10, true);
  }
  throw new BadRequestError(INVALID_ZIP);
}

function join(chunks: Uint8Array[], length: number): Uint8Array {
  const first = chunks[0];
  if (chunks.length === 1 && first !== undefined) return first;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Unpacks a zip, charging the budget by the bytes it actually produces rather
 * than by the sizes its entries declare.
 */
export function unzipEntries(
  archive: Uint8Array,
  maxExtractedBytes: number,
  tooLargeMessage: string,
): Record<string, Uint8Array> {
  if (declaredEntries(archive) > MAX_ZIP_ENTRIES) throw new BadRequestError(TOO_MANY_FILES);

  const entries: Record<string, Uint8Array> = {};
  let seen = 0;
  let total = 0;
  const unzip = new Unzip((file) => {
    seen++;
    if (seen > MAX_ZIP_ENTRIES) throw new BadRequestError(TOO_MANY_FILES);
    const directory = file.name.endsWith('/');
    const chunks: Uint8Array[] = [];
    let length = 0;
    file.ondata = (error, data, final) => {
      if (error) {
        if (error instanceof BadRequestError) throw error;
        throw new BadRequestError(INVALID_ZIP);
      }
      total += data.length;
      if (total > maxExtractedBytes) throw new BadRequestError(tooLargeMessage);
      if (directory) return;
      chunks.push(data);
      length += data.length;
      if (final) entries[file.name] = join(chunks, length);
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  try {
    for (let offset = 0; offset < archive.length; offset += PUSH_CHUNK_BYTES) {
      const end = Math.min(offset + PUSH_CHUNK_BYTES, archive.length);
      unzip.push(archive.subarray(offset, end), end === archive.length);
    }
  } catch (error) {
    if (error instanceof BadRequestError) throw error;
    throw new BadRequestError(INVALID_ZIP);
  }
  return entries;
}
