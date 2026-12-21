import { Controller } from '@nestjs/common';
import { Implement, implement } from '@orpc/nest';
import { contract } from '@yato/contract';
import { AboutService } from './about.service.js';

const os = implement(contract.about);

@Controller()
export class AboutController {
  constructor(private readonly about: AboutService) {}

  @Implement(contract.about)
  routes() {
    return {
      toolchains: os.toolchains.handler(() => this.about.defaultToolchains()),
      machines: os.machines.handler(() => this.about.machines()),
      introduction: os.introduction.handler(() => this.about.introduction()),
    };
  }
}
