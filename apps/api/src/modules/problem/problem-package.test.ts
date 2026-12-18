import {
  ATTACHMENT_MAX_BYTES,
  type ProblemManifest,
  ProblemManifestSchema,
  STATEMENT_MAX_LENGTH,
} from '@yato/contract';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { type ProblemPackage, readProblemPackage, writeProblemPackage } from './problem-package.js';

const manifest = (overrides: Record<string, unknown> = {}) =>
  ProblemManifestSchema({ format: 'yato/1', title: 'A + B', ...overrides }) as ProblemManifest;

/** A zip from text or bytes, keyed by path. */
const archive = (files: Record<string, string | Uint8Array>) =>
  zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, data]) => [path, typeof data === 'string' ? strToU8(data) : data]),
    ),
  );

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

const manyEntries = () =>
  zipSync(Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [`f${i}.txt`, new Uint8Array()])));

const packageWith = (overrides: Partial<ProblemPackage> = {}): ProblemPackage => ({
  manifest: manifest(),
  statement: '',
  checker: '',
  interactive: false,
  attachments: [],
  testcases: [{ name: 'sample', input: strToU8('1 2'), output: strToU8('3') }],
  ...overrides,
});

describe('problem packages', () => {
  it('round-trips a package with subtasks, an attachment, a checker and three testcases', () => {
    const pkg = packageWith({
      manifest: manifest({
        tags: ['easy'],
        time_limit_ms: 1500,
        memory_limit_mb: 128,
        strict_output: false,
        statement_pdf: 'statement.pdf',
        visibility: { statement: 'open', source_code: 'hidden' },
        submit_open: true,
        scoring: 'subtasks',
        subtasks: [
          { name: 'Small', points: 30, testcases: ['small-*', 'sample'] },
          { name: 'All', points: 70, testcases: ['*'] },
        ],
      }),
      statement: '# Sum',
      checker: 'int main() {}',
      attachments: [{ name: 'statement.pdf', data: strToU8('%PDF') }],
      testcases: [
        { name: 'big', input: strToU8('100'), output: strToU8('200') },
        { name: 'sample', input: strToU8('1 2'), output: strToU8('3') },
        { name: 'small-1', input: strToU8('1'), output: strToU8('2') },
      ],
    });
    expect(readProblemPackage(writeProblemPackage(pkg), 1e8)).toEqual(pkg);
  });

  it('reads interactor.cpp as an interactive problem with the source as its checker', () => {
    const pkg = readProblemPackage(
      archive({
        'problem.yaml': stringify(manifest()),
        'interactor.cpp': 'int main() {}',
        'tests/1.in': '1',
        'tests/1.ans': '',
      }),
      1e8,
    );
    expect(pkg).toMatchObject({ interactive: true, checker: 'int main() {}' });
  });

  it('refuses an empty interactor.cpp while reading, before an import writes anything', () => {
    const empty = archive({
      'problem.yaml': stringify(manifest()),
      'interactor.cpp': '\n',
      'tests/1.in': '1',
      'tests/1.ans': '',
    });
    expect(() => readProblemPackage(empty, 1e8)).toThrow('interactor.cpp: the interactor is empty');
  });

  it('refuses a package with both checker.cpp and interactor.cpp', () => {
    const both = archive({
      'problem.yaml': stringify(manifest()),
      'checker.cpp': 'checker',
      'interactor.cpp': 'interactor',
      'tests/1.in': '1',
      'tests/1.ans': '2',
    });
    expect(() => readProblemPackage(both, 1e8)).toThrow('A package has either checker.cpp or interactor.cpp, not both');
  });

  it('writes an interactive problem as interactor.cpp, not checker.cpp', () => {
    const entries = unzipSync(writeProblemPackage(packageWith({ interactive: true, checker: 'int main() {}' })));
    expect(new TextDecoder().decode(entries['interactor.cpp'])).toBe('int main() {}');
    expect(entries['checker.cpp']).toBeUndefined();
  });

  it('writes a checker as checker.cpp, not interactor.cpp', () => {
    const entries = unzipSync(writeProblemPackage(packageWith({ checker: 'int main() {}' })));
    expect(new TextDecoder().decode(entries['checker.cpp'])).toBe('int main() {}');
    expect(entries['interactor.cpp']).toBeUndefined();
  });

  it('reads a package nested in one top-level folder like one at the root', () => {
    const nested = archive({
      'a-plus-b/problem.yaml': stringify(manifest({ title: 'Nested' })),
      'a-plus-b/statement.md': '# Nested',
      'a-plus-b/tests/1.in': '1',
      'a-plus-b/tests/1.ans': '2',
      'elsewhere.txt': 'ignored',
    });
    expect(readProblemPackage(nested, 1e8)).toMatchObject({
      manifest: { title: 'Nested' },
      statement: '# Nested',
      testcases: [{ name: '1' }],
    });
  });

  it('ignores files outside the format, such as unpaired testdata and nested attachments', () => {
    const pkg = readProblemPackage(
      archive({
        'problem.yaml': stringify(manifest()),
        'README.md': 'notes',
        'attachments/nested/figure.png': 'png',
        'tests/1.in': '1',
        'tests/1.ans': '2',
        'tests/orphan.in': 'no answer',
      }),
      1e8,
    );
    expect(pkg.attachments).toEqual([]);
    expect(pkg.testcases.map((testcase) => testcase.name)).toEqual(['1']);
  });

  it('writes the same bytes for the same package, so equal packages compare equal', () => {
    const pkg = packageWith();
    expect(writeProblemPackage(pkg)).toEqual(writeProblemPackage(pkg));
  });

  it('refuses a zip without problem.yaml at its root', () => {
    expect(() => readProblemPackage(archive({ 'tests/1.in': '1', 'tests/1.ans': '2' }), 1e8)).toThrow(
      'The package has no problem.yaml at its root',
    );
  });

  it('names problem.yaml when the YAML does not parse', () => {
    let yamlMessage = '';
    try {
      parse('title: [');
    } catch (error) {
      yamlMessage = (error as Error).message;
    }
    expect(() => readProblemPackage(archive({ 'problem.yaml': 'title: [' }), 1e8)).toThrow(
      `problem.yaml: ${yamlMessage}`,
    );
  });

  it('names problem.yaml and the key when the manifest fails validation', () => {
    const bad = archive({ 'problem.yaml': stringify({ format: 'yato/2', title: 'A' }) });
    expect(() => readProblemPackage(bad, 1e8)).toThrow(/^problem\.yaml: .*format/);
  });

  it('refuses a package without testcases', () => {
    expect(() => readProblemPackage(archive({ 'problem.yaml': stringify(manifest()) }), 1e8)).toThrow(
      'The package has no testcases (tests/<name>.in with tests/<name>.ans)',
    );
  });

  it('keeps a subtask whose patterns match no testcase, as the editor and export do', () => {
    const subtasks = [
      { name: 'All', points: 90, testcases: ['*'] },
      { name: 'Missing', points: 10, testcases: ['gone-*'] },
    ];
    const pkg = readProblemPackage(
      archive({
        'problem.yaml': stringify(manifest({ scoring: 'subtasks', subtasks })),
        'tests/1.in': '1',
        'tests/1.ans': '2',
      }),
      1e8,
    );
    expect(pkg.manifest.subtasks).toEqual(subtasks);
  });

  it('refuses a statement_pdf that the package does not carry', () => {
    const bad = archive({
      'problem.yaml': stringify(manifest({ statement_pdf: 'x.pdf' })),
      'tests/1.in': '1',
      'tests/1.ans': '2',
    });
    expect(() => readProblemPackage(bad, 1e8)).toThrow(
      "statement_pdf names attachments/x.pdf, which the package doesn't have",
    );
  });

  it('refuses an attachment whose name could escape its folder', () => {
    const bad = archive({
      'problem.yaml': stringify(manifest()),
      'attachments/bad name.png': 'png',
      'tests/1.in': '1',
      'tests/1.ans': '2',
    });
    expect(() => readProblemPackage(bad, 1e8)).toThrow(
      'attachments/bad name.png: file names may only contain letters, digits, ".", "_" and "-" (max 64 characters) and may not start with a dot',
    );
  });

  it.each(['.', '..', '.hidden'])('refuses an attachment named %s', (name) => {
    const bad = archive({
      'problem.yaml': stringify(manifest()),
      [`attachments/${name}`]: 'png',
      'tests/1.in': '1',
      'tests/1.ans': '2',
    });
    expect(() => readProblemPackage(bad, 1e8)).toThrow(`attachments/${name}:`);
  });

  it('refuses a package that unpacks beyond its budget', () => {
    const bomb = archive({
      'problem.yaml': stringify(manifest()),
      'tests/1.in': new Uint8Array(4096),
      'tests/1.ans': new Uint8Array(1),
    });
    expect(() => readProblemPackage(bomb, 1024)).toThrow('The package is too large when extracted');
  });

  it('refuses a package whose entry inflates past the budget despite declaring a tiny size', () => {
    expect(() => readProblemPackage(lyingArchive('a.bin', 1 << 20), 1024)).toThrow(
      'The package is too large when extracted',
    );
  });

  it('refuses a package with more than 10000 entries', () => {
    expect(() => readProblemPackage(manyEntries(), 1e8)).toThrow('The archive has too many files');
  });

  it('refuses a statement longer than the statement limit', () => {
    const long = archive({
      'problem.yaml': stringify(manifest()),
      'statement.md': 'x'.repeat(STATEMENT_MAX_LENGTH + 1),
      'tests/1.in': '1',
      'tests/1.ans': '2',
    });
    expect(() => readProblemPackage(long, 1e9)).toThrow(
      `statement.md: the statement is longer than ${STATEMENT_MAX_LENGTH} characters`,
    );
  });

  it('refuses an attachment larger than the attachment limit', () => {
    // Stored, not deflated: 32 MiB through deflate and inflate is slow under coverage.
    const big = zipSync({
      'problem.yaml': strToU8(stringify(manifest())),
      'attachments/big.bin': [new Uint8Array(ATTACHMENT_MAX_BYTES + 1), { level: 0 }],
      'tests/1.in': strToU8('1'),
      'tests/1.ans': strToU8('2'),
    });
    expect(() => readProblemPackage(big, 1e9)).toThrow(
      `attachments/big.bin: the attachment is larger than ${ATTACHMENT_MAX_BYTES / 1024 / 1024} MB`,
    );
  });
});
