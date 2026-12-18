import { Injectable } from '@nestjs/common';
import { ATTACHMENT_MAX_BYTES, AttachmentNameSchema, accepts } from '@yato/contract';
import type { Actor } from '../../common/actor.js';
import { BadRequestError, NotFoundError } from '../../common/errors.js';
import { StorageService } from '../../storage/storage.service.js';
import { ProblemRepository } from './problem.repository.js';
import { ProblemService } from './problem.service.js';

/** Files a statement links to (figures, samples). They follow the statement's visibility. */
@Injectable()
export class AttachmentService {
  constructor(
    private readonly problemService: ProblemService,
    private readonly problems: ProblemRepository,
    private readonly storage: StorageService,
  ) {}

  async list(actor: Actor, problemId: number) {
    await this.problemService.access(actor, problemId);
    const rows = await this.problems.listAttachments(problemId);
    return rows.map((row) => ({ name: row.name, size: row.size }));
  }

  async upload(actor: Actor, problemId: number, file: File) {
    await this.problemService.editable(actor, problemId);
    if (!accepts(AttachmentNameSchema, file.name)) {
      throw new BadRequestError(
        'File names may only contain letters, digits, ".", "_" and "-" (max 64 characters) and may not start with a dot',
      );
    }
    if (file.size > ATTACHMENT_MAX_BYTES)
      throw new BadRequestError(`The attachment is too large; the limit is ${ATTACHMENT_MAX_BYTES / 1024 / 1024} MB`);
    await this.storage.put(
      StorageService.attachmentKey(problemId, file.name),
      new Uint8Array(await file.arrayBuffer()),
    );
    await this.problems.upsertAttachment(problemId, file.name, file.size);
    return { name: file.name, size: file.size };
  }

  async delete(actor: Actor, problemId: number, name: string): Promise<void> {
    const { problem } = await this.problemService.editable(actor, problemId);
    // The statement stops pointing at the file first, so a failure later never leaves it pointing at nothing.
    if (problem.statementPdf === name) await this.problems.update(problemId, { statementPdf: null });
    if (!(await this.problems.deleteAttachment(problemId, name))) throw new NotFoundError('Attachment');
    await this.storage.delete(StorageService.attachmentKey(problemId, name));
  }

  async get(actor: Actor, problemId: number, name: string): Promise<File> {
    await this.problemService.access(actor, problemId);
    if (!(await this.problems.hasAttachment(problemId, name))) throw new NotFoundError('Attachment');
    const data = await this.storage.get(StorageService.attachmentKey(problemId, name));
    return new File([new Uint8Array(data)], name, { type: 'application/octet-stream' });
  }
}
