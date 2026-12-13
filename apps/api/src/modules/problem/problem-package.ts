import {
  AttachmentNameSchema,
  accepts,
  CODE_MAX_LENGTH,
  type ProblemManifest,
  ProblemManifestSchema,
} from '@yato/contract';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { parse, stringify } from 'yaml';
import { BadRequestError } from '../../common/errors.js';
import { pairTestcases, type TestcaseFiles } from './testdata-archive.js';

export interface ProblemPackage {
  manifest: ProblemManifest;
  /** `statement.md`, or '' when the package has none. */
  statement: string;
  /** `checker.cpp`, or `interactor.cpp` for an interactive problem; '' when the package has none. */
  checker: string;
  /** The checker is an interactor: the source comes from `interactor.cpp`. */
  interactive: boolean;
  attachments: { name: string; data: Uint8Array }[];
  /** `tests/`, paired and ordered as `readTestdataArchive` does. */
  testcases: TestcaseFiles[];
}

const MANIFEST = 'problem.yaml';
const ATTACHMENTS = 'attachments/';
const TESTS = 'tests/';

const decode = (data: Uint8Array) => new TextDecoder().decode(data);

/** Unpacks a package, refusing one that would use more than `maxExtractedBytes`. */
function unzip(archive: Uint8Array, maxExtractedBytes: number): Record<string, Uint8Array> {
  try {
    let budget = maxExtractedBytes;
    return unzipSync(archive, {
      filter: (file) => {
        if (file.name.endsWith('/')) return false;
        budget -= file.originalSize;
        if (budget < 0) throw new BadRequestError('The package is too large when extracted');
        return true;
      },
    });
  } catch (error) {
    if (error instanceof BadRequestError) throw error;
    throw new BadRequestError('The uploaded file is not a valid zip archive');
  }
}

/** The prefix of a package nested in exactly one top-level folder, or '' at the root. */
function packageRoot(paths: readonly string[]): string {
  if (paths.includes(MANIFEST)) return '';
  const folders = new Set(paths.flatMap((path) => (path.includes('/') ? [path.slice(0, path.indexOf('/') + 1)] : [])));
  if (folders.size !== 1) return '';
  const [folder] = [...folders];
  return folder !== undefined && paths.includes(`${folder}${MANIFEST}`) ? folder : '';
}

/**
 * Reads a `yato/1` package: `problem.yaml` at the root (or in one folder that
 * holds the whole package), `statement.md`, `checker.cpp`,
 * `attachments/<name>` and `tests/<name>.in` + `tests/<name>.ans`.
 *
 * Throws a `BadRequestError` naming the file and key; it never returns a
 * package that would fail to import.
 */
export function readProblemPackage(zip: Uint8Array, maxExtractedBytes: number): ProblemPackage {
  const entries = unzip(zip, maxExtractedBytes);
  const root = packageRoot(Object.keys(entries));
  const files: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(entries)) {
    if (path.startsWith(root)) files[path.slice(root.length)] = data;
  }

  const manifestData = files[MANIFEST];
  if (!manifestData) throw new BadRequestError(`The package has no ${MANIFEST} at its root`);

  let raw: unknown;
  try {
    raw = parse(decode(manifestData));
  } catch (error) {
    throw new BadRequestError(`${MANIFEST}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parsed = ProblemManifestSchema(raw);
  if (!accepts(ProblemManifestSchema, raw)) {
    throw new BadRequestError(`${MANIFEST}: ${(parsed as unknown as { summary: string }).summary}`);
  }
  const manifest = parsed as ProblemManifest;

  const checkerData = files['checker.cpp'];
  const interactorData = files['interactor.cpp'];
  if (checkerData !== undefined && interactorData !== undefined) {
    throw new BadRequestError('A package has either checker.cpp or interactor.cpp, not both');
  }
  const interactive = interactorData !== undefined;
  const sourceFile = interactive ? 'interactor.cpp' : 'checker.cpp';
  const source = interactive ? interactorData : checkerData;
  const checker = source === undefined ? '' : decode(source);
  // The settings update would refuse it too, but only after an import that
  // creates a problem has already created it.
  if (interactive && checker.trim() === '') {
    throw new BadRequestError('interactor.cpp: the interactor is empty');
  }
  if (checker.length > CODE_MAX_LENGTH) {
    throw new BadRequestError(
      `${sourceFile}: the ${interactive ? 'interactor' : 'checker'} is longer than ${CODE_MAX_LENGTH} characters`,
    );
  }

  const attachments: { name: string; data: Uint8Array }[] = [];
  const tests: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(files)) {
    if (path.startsWith(ATTACHMENTS)) {
      const name = path.slice(ATTACHMENTS.length);
      // A nested path cannot be an attachment name, so it is outside the format.
      if (name.includes('/')) continue;
      if (!accepts(AttachmentNameSchema, name)) {
        throw new BadRequestError(
          `${path}: file names may only contain letters, digits, ".", "_" and "-" (max 64 characters)`,
        );
      }
      attachments.push({ name, data });
    } else if (path.startsWith(TESTS)) {
      tests[path.slice(TESTS.length)] = data;
    }
  }
  attachments.sort((a, b) => a.name.localeCompare(b.name));

  const testcases = pairTestcases(tests);
  if (testcases.length === 0) {
    throw new BadRequestError('The package has no testcases (tests/<name>.in with tests/<name>.ans)');
  }

  // A subtask that matches no testcase is kept, as the editor keeps it, so an
  // exported problem always imports again. It earns nothing until testdata matches.

  if (manifest.statement_pdf !== null && !attachments.some((file) => file.name === manifest.statement_pdf)) {
    throw new BadRequestError(
      `statement_pdf names ${ATTACHMENTS}${manifest.statement_pdf}, which the package doesn't have`,
    );
  }

  return {
    manifest,
    statement: files['statement.md'] ? decode(files['statement.md']) : '',
    checker,
    interactive,
    attachments,
    testcases,
  };
}

/**
 * Writes a package: `problem.yaml` with every key in a fixed order, then the
 * files in deterministic order, so equal packages give equal bytes. Timestamps
 * are fixed, so two writes of one package are identical.
 */
export function writeProblemPackage(pkg: ProblemPackage): Uint8Array {
  const { manifest } = pkg;
  const canonical: ProblemManifest = {
    format: manifest.format,
    title: manifest.title,
    tags: manifest.tags,
    time_limit_ms: manifest.time_limit_ms,
    memory_limit_mb: manifest.memory_limit_mb,
    strict_output: manifest.strict_output,
    statement_pdf: manifest.statement_pdf,
    visibility: {
      statement: manifest.visibility.statement,
      source_code: manifest.visibility.source_code,
    },
    submit_open: manifest.submit_open,
    scoring: manifest.scoring,
    subtasks: manifest.subtasks,
  };

  const entries: Record<string, Uint8Array> = { [MANIFEST]: strToU8(stringify(canonical)) };
  if (pkg.statement !== '') entries['statement.md'] = strToU8(pkg.statement);
  if (pkg.interactive) {
    if (pkg.checker !== '') entries['interactor.cpp'] = strToU8(pkg.checker);
  } else if (pkg.checker !== '') {
    entries['checker.cpp'] = strToU8(pkg.checker);
  }
  for (const attachment of [...pkg.attachments].sort((a, b) => a.name.localeCompare(b.name))) {
    entries[`${ATTACHMENTS}${attachment.name}`] = attachment.data;
  }
  for (const testcase of pkg.testcases) {
    entries[`${TESTS}${testcase.name}.in`] = testcase.input;
    entries[`${TESTS}${testcase.name}.ans`] = testcase.output;
  }
  return zipSync(entries, { mtime: new Date(Date.UTC(1980, 0, 1)) });
}
