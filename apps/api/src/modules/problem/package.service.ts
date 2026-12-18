import { Injectable } from '@nestjs/common';
import { AccessLevel, PACKAGE_FORMAT, type ProblemManifest, ScoreMode } from '@yato/contract';
import { type Actor, requireAdmin } from '../../common/actor.js';
import { sha256 } from '../../common/crypto.js';
import { BadRequestError } from '../../common/errors.js';
import { config } from '../../config.js';
import { StorageService } from '../../storage/storage.service.js';
import { type NewTestcase, ProblemRepository } from './problem.repository.js';
import { ProblemService } from './problem.service.js';
import { type ProblemPackage, readProblemPackage, writeProblemPackage } from './problem-package.js';
import { orphanedHashes } from './testdata.js';

/** A testdata upload may unpack to this many times its size; packages hold the same data plus a statement. */
const MAX_EXPANSION = 4;

type VisibilityWord = ProblemManifest['visibility']['statement'];

const accessWord = (level: number): VisibilityWord =>
  level === AccessLevel.OPEN ? 'open' : level === AccessLevel.ADMIN ? 'admin' : 'hidden';

const accessLevel = (word: VisibilityWord) =>
  word === 'open' ? AccessLevel.OPEN : word === 'admin' ? AccessLevel.ADMIN : AccessLevel.HIDDEN;

/** Moves a whole problem out as a `yato/1` package, and back in. */
@Injectable()
export class PackageService {
  constructor(
    private readonly problems: ProblemService,
    private readonly repository: ProblemRepository,
    private readonly storage: StorageService,
  ) {}

  /** The problem's settings, statement, checker, attachments and testcases as a zip; editors only. */
  async exportPackage(actor: Actor, problemId: number): Promise<File> {
    const { problem } = await this.problems.editable(actor, problemId);
    const [attachments, testcases] = await Promise.all([
      this.repository.listAttachments(problemId),
      this.repository.listTestcases(problemId),
    ]);

    const files = [];
    for (const attachment of attachments) {
      const data = await this.storage.get(StorageService.attachmentKey(problemId, attachment.name));
      files.push({ name: attachment.name, data: new Uint8Array(data) });
    }

    const cases = [];
    for (const testcase of testcases) {
      const [input, output] = await Promise.all([
        this.storage.get(StorageService.testdataKey(problemId, testcase.inputSha256)),
        this.storage.get(StorageService.testdataKey(problemId, testcase.outputSha256)),
      ]);
      cases.push({ name: testcase.name, input: new Uint8Array(input), output: new Uint8Array(output) });
    }

    const manifest: ProblemManifest = {
      format: PACKAGE_FORMAT,
      title: problem.title,
      tags: problem.tags,
      time_limit_ms: problem.timeLimitMs,
      memory_limit_mb: Math.round(problem.memoryLimitKb / 1024),
      strict_output: problem.strictOutput,
      statement_pdf: problem.statementPdf,
      visibility: {
        statement: accessWord(problem.contentAccess),
        source_code: problem.codeviewAccess === AccessLevel.OPEN ? 'open' : 'hidden',
      },
      submit_open: problem.submitOpen,
      scoring: problem.scoreMode === ScoreMode.GROUP_MIN ? 'subtasks' : 'per-testcase',
      subtasks: problem.subtasks,
    };

    const zip = writeProblemPackage({
      manifest,
      statement: problem.content,
      checker: problem.checker,
      interactive: problem.interactive,
      attachments: files,
      testcases: cases,
    });
    return new File([new Uint8Array(zip)], `problem-${problemId}.zip`, { type: 'application/zip' });
  }

  /**
   * Imports a package, replacing everything the problem had, or creates a
   * new problem owned by the actor when `problemId` is absent (admins only).
   * The whole package is validated before the first write.
   */
  async importPackage(actor: Actor, file: File, problemId?: number): Promise<{ id: number }> {
    requireAdmin(actor);
    if (problemId !== undefined) await this.problems.editable(actor, problemId);

    if (file.size > config.maxUploadBytes) {
      throw new BadRequestError(`The package is too large; the limit is ${config.maxUploadBytes / 1024 / 1024} MB`);
    }
    const pkg = readProblemPackage(new Uint8Array(await file.arrayBuffer()), config.maxUploadBytes * MAX_EXPANSION);

    let id = problemId;
    let created = false;
    if (id === undefined) {
      id = (await this.problems.create(actor, pkg.manifest.title)).id;
      created = true;
    }

    try {
      await this.replace(actor, id, pkg);
    } catch (error) {
      if (!created) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      throw new BadRequestError(
        `Problem ${id} was created, but the import stopped: ${reason}. Import the package into it again to finish.`,
      );
    }
    return { id };
  }

  /** Writes in an order that leaves the problem consistent if a later step fails. */
  private async replace(actor: Actor, id: number, pkg: ProblemPackage): Promise<void> {
    const { manifest } = pkg;
    await this.problems.update(actor, id, {
      title: manifest.title,
      content: pkg.statement,
      tags: manifest.tags,
      contentAccess: accessLevel(manifest.visibility.statement),
      codeviewAccess: manifest.visibility.source_code === 'open' ? AccessLevel.OPEN : AccessLevel.HIDDEN,
      submitOpen: manifest.submit_open,
      timeLimitMs: manifest.time_limit_ms,
      memoryLimitKb: manifest.memory_limit_mb * 1024,
      scoreMode: manifest.scoring === 'subtasks' ? ScoreMode.GROUP_MIN : ScoreMode.AVERAGE,
      subtasks: manifest.subtasks,
      strictOutput: manifest.strict_output,
      checker: pkg.checker,
      interactive: pkg.interactive,
    });
    // The remaining writes go through the repository: the settings update
    // above may have made the problem more private, and a peer administrator
    // who could import it must still be able to finish.

    await this.replaceAttachments(id, pkg.attachments);
    await this.replaceTestcases(id, pkg.testcases);

    // Last, so the PDF statement's attachment is already there.
    await this.repository.update(id, { statementPdf: manifest.statement_pdf });
  }

  private async replaceAttachments(id: number, attachments: readonly { name: string; data: Uint8Array }[]) {
    const incoming = new Set(attachments.map((attachment) => attachment.name));
    for (const old of await this.repository.listAttachments(id)) {
      if (incoming.has(old.name)) continue;
      await this.repository.deleteAttachment(id, old.name);
      await this.storage.delete(StorageService.attachmentKey(id, old.name));
    }
    for (const attachment of attachments) {
      await this.storage.put(StorageService.attachmentKey(id, attachment.name), attachment.data);
      await this.repository.upsertAttachment(id, attachment.name, attachment.data.length);
    }
  }

  private async replaceTestcases(
    id: number,
    testcases: readonly { name: string; input: Uint8Array; output: Uint8Array }[],
  ) {
    const previous = await this.repository.listTestcases(id);
    // Every file is stored before the rows switch, in one transaction, so a
    // failed write leaves the old testcases in place.

    const rows: NewTestcase[] = [];
    for (const [ordinal, testcase] of testcases.entries()) {
      const inputSha256 = sha256(testcase.input);
      const outputSha256 = sha256(testcase.output);
      await this.storage.put(StorageService.testdataKey(id, inputSha256), testcase.input);
      await this.storage.put(StorageService.testdataKey(id, outputSha256), testcase.output);
      rows.push({
        ordinal,
        name: testcase.name,
        inputSha256,
        outputSha256,
        inputSize: testcase.input.length,
        outputSize: testcase.output.length,
      });
    }
    await this.repository.replaceTestcases(id, rows);
    for (const hash of orphanedHashes(previous, rows)) {
      await this.storage.delete(StorageService.testdataKey(id, hash));
    }
  }
}
