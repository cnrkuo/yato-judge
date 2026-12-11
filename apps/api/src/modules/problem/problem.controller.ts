import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '@yato/contract';
import type { Actor } from '../../common/actor.js';
import { CurrentActor } from '../../common/auth.guard.js';
import { OK } from '../../common/orpc.js';
import { AttachmentService } from './attachment.service.js';
import { PackageService } from './package.service.js';
import { ProblemService } from './problem.service.js';
import { TestdataService } from './testdata.service.js';

const os = implement(contract.problem);

@Controller()
export class ProblemController {
  constructor(
    private readonly problems: ProblemService,
    private readonly testdata: TestdataService,
    private readonly attachments: AttachmentService,
    private readonly packages: PackageService,
  ) {}

  @Implement(contract.problem)
  routes(@CurrentActor() actor: Actor) {
    return {
      list: os.list.handler(({ input }) => this.problems.list(actor, input)),
      get: os.get.handler(({ input }) => this.problems.get(actor, input.id)),
      create: os.create.handler(({ input }) => this.problems.create(actor, input.title)),
      update: os.update.handler(async ({ input: { id, ...patch } }) => {
        await this.problems.update(actor, id, patch);
        return OK;
      }),
      stats: os.stats.handler(({ input }) => this.problems.stats(actor, input.id)),
      tags: os.tags.handler(() => this.problems.tags(actor)),
      find: os.find.handler(({ input }) => this.problems.find(actor, input)),

      listTestcases: os.listTestcases.handler(({ input }) => this.testdata.list(actor, input.problemId)),
      uploadTestdata: os.uploadTestdata.handler(({ input }) =>
        this.testdata.upload(actor, input.problemId, input.archive),
      ),
      clearTestdata: os.clearTestdata.handler(async ({ input }) => {
        await this.testdata.clear(actor, input.problemId);
        return OK;
      }),
      previewTestcase: os.previewTestcase.handler(({ input }) =>
        this.testdata.preview(actor, input.problemId, input.testcaseId),
      ),
      getTestcaseFile: os.getTestcaseFile.handler(({ input }) =>
        this.testdata.file(actor, input.problemId, input.testcaseId, input.kind),
      ),

      listAttachments: os.listAttachments.handler(({ input }) => this.attachments.list(actor, input.problemId)),
      uploadAttachment: os.uploadAttachment.handler(({ input }) =>
        this.attachments.upload(actor, input.problemId, input.file),
      ),
      deleteAttachment: os.deleteAttachment.handler(async ({ input }) => {
        await this.attachments.delete(actor, input.problemId, input.name);
        return OK;
      }),
      getAttachment: os.getAttachment.handler(({ input }) => this.attachments.get(actor, input.problemId, input.name)),

      exportPackage: os.exportPackage.handler(({ input }) => this.packages.exportPackage(actor, input.problemId)),
      importPackage: os.importPackage.handler(({ input }) =>
        this.packages.importPackage(actor, input.file, input.problemId),
      ),
    };
  }
}
