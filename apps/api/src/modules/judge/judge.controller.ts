import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '@yato/contract';
import { BearerToken } from '../../common/auth.guard.js';
import { OK } from '../../common/orpc.js';
import { JudgeService } from './judge.service.js';

const os = implement(contract.judge);

@Controller()
export class JudgeController {
  constructor(private readonly judge: JudgeService) {}

  @Implement(contract.judge)
  routes(@BearerToken() token: string | undefined) {
    return {
      // `signal` aborts when the judge hangs up, so a held fetch stops waiting.
      fetch: os.fetch.handler(async ({ input, signal }) =>
        this.judge.fetch(await this.judge.authenticate(token), input.languages, {
          waitSec: input.waitSec,
          signal,
          features: input.features,
          toolchains: input.toolchains,
          variants: input.variants,
        }),
      ),
      testdata: os.testdata.handler(async ({ input }) => {
        return this.judge.testdata(await this.judge.authenticate(token), input);
      }),
      progress: os.progress.handler(async ({ input }) => {
        await this.judge.progress(await this.judge.authenticate(token), input);
        return OK;
      }),
      report: os.report.handler(async ({ input }) => {
        await this.judge.report(await this.judge.authenticate(token), input);
        return OK;
      }),
    };
  }
}
