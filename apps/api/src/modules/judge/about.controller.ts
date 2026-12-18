import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '@yato/contract';
import { JudgeService } from './judge.service.js';

const os = implement(contract.about);

@Controller()
export class AboutController {
  constructor(private readonly judge: JudgeService) {}

  @Implement(contract.about)
  routes() {
    return {
      toolchains: os.toolchains.handler(() => this.judge.defaultToolchains()),
    };
  }
}
