import { AccessLevel, type ProblemManifest, ProblemManifestSchema, ScoreMode } from '@yato/contract';
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { sha256 } from '../../common/crypto.js';
import { ForbiddenError, UnauthorizedError } from '../../common/errors.js';
import type { StorageService } from '../../storage/storage.service.js';
import { StorageService as Storage } from '../../storage/storage.service.js';
import { admin, fake, guest, user } from '../../testing/fixtures.js';
import { PackageService } from './package.service.js';
import type { ProblemRepository } from './problem.repository.js';
import type { ProblemService } from './problem.service.js';
import { type ProblemPackage, readProblemPackage, writeProblemPackage } from './problem-package.js';

const owner = { id: admin.id, username: admin.username, level: admin.level };

const manifest = (overrides: Record<string, unknown> = {}) =>
  ProblemManifestSchema({ format: 'yato/1', title: 'A + B', ...overrides }) as ProblemManifest;

const fileOf = (pkg: ProblemPackage) =>
  new File([new Uint8Array(writeProblemPackage(pkg))], 'problem.zip', { type: 'application/zip' });

/** An in-memory problem, testcase and attachment store behind the services the package service uses. */
function harness(editable?: (actor: unknown, id: number) => Promise<unknown>) {
  let nextId = 1;
  let failingKey: string | undefined;
  const problems = new Map<number, Record<string, unknown>>();
  const testcases = new Map<number, Record<string, unknown>[]>();
  const attachments = new Map<number, { name: string; size: number }[]>();
  const blobs = new Map<string, Uint8Array>();
  let updateCalls = 0;

  const addProblem = (id: number, row: Record<string, unknown> = {}) => {
    problems.set(id, {
      id,
      ownerId: admin.id,
      title: 'A problem',
      content: '',
      tags: [],
      statementPdf: null,
      contentAccess: AccessLevel.OPEN,
      codeviewAccess: AccessLevel.HIDDEN,
      submitOpen: false,
      timeLimitMs: 1000,
      memoryLimitKb: 262144,
      scoreMode: ScoreMode.AVERAGE,
      subtasks: [],
      checker: '',
      interactive: false,
      strictOutput: true,
      ...row,
    });
    return id;
  };

  const addAttachment = (id: number, name: string, data: Uint8Array) => {
    blobs.set(Storage.attachmentKey(id, name), data);
    attachments.set(id, [
      ...(attachments.get(id) ?? []).filter((file) => file.name !== name),
      { name, size: data.length },
    ]);
  };

  const addTestcase = (id: number, name: string, input: string, output: string) => {
    const inputData = strToU8(input);
    const outputData = strToU8(output);
    const inputSha256 = sha256(inputData);
    const outputSha256 = sha256(outputData);
    blobs.set(Storage.testdataKey(id, inputSha256), inputData);
    blobs.set(Storage.testdataKey(id, outputSha256), outputData);
    const rows = testcases.get(id) ?? [];
    testcases.set(id, [
      ...rows,
      {
        ordinal: rows.length,
        name,
        inputSha256,
        outputSha256,
        inputSize: inputData.length,
        outputSize: outputData.length,
      },
    ]);
  };

  const service = new PackageService(
    fake<ProblemService>({
      editable:
        editable ??
        (async (_actor: unknown, id: number) => {
          const problem = problems.get(id);
          if (!problem) throw new Error(`no problem ${id}`);
          return { problem, owner };
        }),
      create: async (_actor: unknown, title: string) => {
        const id = nextId++;
        addProblem(id, { title });
        return { id };
      },
      update: async (_actor: unknown, id: number, patch: Record<string, unknown>) => {
        updateCalls++;
        problems.set(id, { ...problems.get(id), ...patch });
      },
    }),
    fake<ProblemRepository>({
      listAttachments: async (id: number) => [...(attachments.get(id) ?? [])],
      listTestcases: async (id: number) => [...(testcases.get(id) ?? [])],
      upsertAttachment: async (id: number, name: string, size: number) =>
        void addAttachment(id, name, blobs.get(Storage.attachmentKey(id, name)) ?? new Uint8Array(size)),
      deleteAttachment: async (id: number, name: string) => {
        attachments.set(
          id,
          (attachments.get(id) ?? []).filter((file) => file.name !== name),
        );
        return true;
      },
      replaceTestcases: async (id: number, rows: Record<string, unknown>[]) => void testcases.set(id, rows),
      update: async (id: number, patch: Record<string, unknown>) => {
        problems.set(id, { ...problems.get(id), ...patch });
      },
    }),
    fake<StorageService>({
      put: async (key: string, data: Uint8Array) => {
        if (key === failingKey) throw new Error('disk full');
        blobs.set(key, new Uint8Array(data));
      },
      get: async (key: string) => Buffer.from(blobs.get(key) ?? new Uint8Array()),
      delete: async (key: string) => void blobs.delete(key),
    }),
  );

  return {
    addProblem,
    addAttachment,
    addTestcase,
    service,
    problems,
    testcases,
    attachments,
    blobs,
    updateCalls: () => updateCalls,
    failOn: (key: string) => {
      failingKey = key;
    },
  };
}

describe('PackageService.export', () => {
  it('exports the settings, statement, checker, attachments and testcases as a zip', async () => {
    const h = harness();
    h.addProblem(1, {
      title: 'A + B',
      content: '# Sum',
      tags: ['easy'],
      statementPdf: 'statement.pdf',
      submitOpen: true,
      timeLimitMs: 1500,
      memoryLimitKb: 131072,
      scoreMode: ScoreMode.GROUP_MIN,
      subtasks: [{ name: 'Small', points: 100, testcases: ['*'] }],
      checker: 'int main() {}',
    });
    h.addAttachment(1, 'statement.pdf', strToU8('%PDF'));
    h.addTestcase(1, 'sample', '1 2', '3');
    const file = await h.service.exportPackage(admin, 1);
    expect([file.name, file.type]).toEqual(['problem-1.zip', 'application/zip']);
    const pkg = readProblemPackage(new Uint8Array(await file.arrayBuffer()), 1e8);
    expect(pkg).toMatchObject({
      manifest: {
        title: 'A + B',
        tags: ['easy'],
        time_limit_ms: 1500,
        memory_limit_mb: 128,
        statement_pdf: 'statement.pdf',
        visibility: { statement: 'open', source_code: 'hidden' },
        submit_open: true,
        scoring: 'subtasks',
        subtasks: [{ name: 'Small', points: 100, testcases: ['*'] }],
      },
      statement: '# Sum',
      checker: 'int main() {}',
      attachments: [{ name: 'statement.pdf' }],
      testcases: [{ name: 'sample' }],
    });
  });
});

describe('PackageService.importPackage', () => {
  it('round-trips: export, import as a new problem, export again gives the same bytes', async () => {
    const h = harness();
    h.addProblem(1, {
      title: 'A + B',
      content: '# Sum',
      tags: ['easy'],
      statementPdf: 'statement.pdf',
      timeLimitMs: 1500,
      memoryLimitKb: 131072,
      scoreMode: ScoreMode.GROUP_MIN,
      subtasks: [
        { name: 'Small', points: 30, testcases: ['small-*', 'sample'] },
        { name: 'All', points: 70, testcases: ['*'] },
      ],
      checker: 'int main() {}',
    });
    h.addAttachment(1, 'statement.pdf', strToU8('%PDF'));
    for (const name of ['big', 'sample', 'small-1']) h.addTestcase(1, name, name, name.toUpperCase());

    const first = await h.service.exportPackage(admin, 1);
    const { id } = await h.service.importPackage(admin, first);
    const second = await h.service.exportPackage(admin, id);
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(new Uint8Array(await first.arrayBuffer()));
  });

  it('replaces the attachments and testcases of an existing problem instead of merging them', async () => {
    const h = harness();
    h.addProblem(2);
    h.addAttachment(2, 'old.txt', strToU8('old'));
    h.addAttachment(2, 'keep.png', strToU8('before'));
    h.addTestcase(2, 'x', 'x', 'X');
    h.addTestcase(2, 'y', 'y', 'Y');
    const kept = strToU8('after');

    const pkg = {
      manifest: manifest(),
      statement: '',
      checker: '',
      interactive: false,
      attachments: [
        { name: 'keep.png', data: kept },
        { name: 'new.txt', data: strToU8('new') },
      ],
      testcases: [{ name: 'z', input: strToU8('z'), output: strToU8('Z') }],
    };
    await h.service.importPackage(admin, fileOf(pkg), 2);

    expect([...(h.attachments.get(2) ?? [])].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'keep.png', size: kept.length },
      { name: 'new.txt', size: 3 },
    ]);
    expect(h.blobs.has(Storage.attachmentKey(2, 'old.txt'))).toBe(false);
    expect(h.blobs.get(Storage.attachmentKey(2, 'keep.png'))).toEqual(kept);
    expect((h.testcases.get(2) ?? []).map((row) => row.name)).toEqual(['z']);
    // Edit rights are checked once: the rest of the write does not re-check them after the visibility changes.
    expect(h.updateCalls()).toBe(1);
  });

  it('keeps the old testcases when storing the new testdata fails', async () => {
    const h = harness();
    h.addProblem(2);
    h.addTestcase(2, 'x', 'x', 'X');
    h.addTestcase(2, 'y', 'y', 'Y');
    const second = strToU8('second input');
    h.failOn(Storage.testdataKey(2, sha256(second)));
    const pkg = {
      manifest: manifest(),
      statement: '',
      checker: '',
      interactive: false,
      attachments: [],
      testcases: [
        { name: 'a', input: strToU8('first input'), output: strToU8('A') },
        { name: 'b', input: second, output: strToU8('B') },
      ],
    };

    await expect(h.service.importPackage(admin, fileOf(pkg), 2)).rejects.toThrow('disk full');

    expect((h.testcases.get(2) ?? []).map((row) => row.name)).toEqual(['x', 'y']);
  });

  it('refuses a non-administrator importing without a problem', async () => {
    const h = harness();
    await expect(
      h.service.importPackage(
        user,
        fileOf({
          manifest: manifest(),
          statement: '',
          checker: '',
          interactive: false,
          attachments: [],
          testcases: [{ name: 'a', input: strToU8('a'), output: strToU8('A') }],
        }),
      ),
    ).rejects.toThrow(ForbiddenError);
    expect(h.problems.size).toBe(0);
  });

  it('refuses an anonymous visitor before reading the package', async () => {
    const h = harness();
    const notZip = new File([strToU8('not a zip')], 'not-a-zip.zip');
    await expect(h.service.importPackage(guest, notZip)).rejects.toThrow(UnauthorizedError);
    expect(h.problems.size).toBe(0);
  });

  it('refuses an ordinary user before reading the package', async () => {
    const h = harness();
    const notZip = new File([strToU8('not a zip')], 'not-a-zip.zip');
    await expect(h.service.importPackage(user, notZip)).rejects.toThrow(ForbiddenError);
    expect(h.problems.size).toBe(0);
  });

  it('refuses an administrator who may not edit the problem before reading the package', async () => {
    const h = harness(async () => {
      throw new ForbiddenError('You may not edit this problem');
    });
    const notZip = new File([strToU8('not a zip')], 'not-a-zip.zip');
    await expect(h.service.importPackage(admin, notZip, 2)).rejects.toThrow('You may not edit this problem');
  });

  it('validates the package before writing anything', async () => {
    const h = harness();
    const empty = fileOf({
      manifest: manifest(),
      statement: '',
      checker: '',
      interactive: false,
      attachments: [],
      testcases: [],
    });
    await expect(h.service.importPackage(admin, empty)).rejects.toThrow(
      'The package has no testcases (tests/<name>.in with tests/<name>.ans)',
    );
    expect(h.problems.size).toBe(0);
  });

  it('names a problem it created when a later write fails, telling the administrator to import again', async () => {
    const h = harness();
    h.failOn(Storage.attachmentKey(1, 'figure.png'));
    const pkg = {
      manifest: manifest(),
      statement: '',
      checker: '',
      interactive: false,
      attachments: [{ name: 'figure.png', data: strToU8('png') }],
      testcases: [{ name: 'a', input: strToU8('a'), output: strToU8('A') }],
    };
    await expect(h.service.importPackage(admin, fileOf(pkg))).rejects.toThrow(
      'Problem 1 was created, but the import stopped: disk full. Import the package into it again to finish.',
    );
  });
});
