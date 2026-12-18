import { Injectable } from '@nestjs/common';
import type { Introductions, Toolchain } from '@yato/contract';
import { config } from '../../config.js';
import { SiteSettingsRepository } from '../admin/site-settings.repository.js';
import { JudgeRepository } from './judge.repository.js';

/** Public information about this site and its bundled judge. */
@Injectable()
export class AboutService {
  constructor(
    private readonly judges: JudgeRepository,
    private readonly settings: SiteSettingsRepository,
  ) {}

  /** The latest manifest reported by the configured bundled judge, if it exists. */
  async defaultToolchains(): Promise<Toolchain[]> {
    return (await this.judges.findByName(config.bundledJudgeName))?.toolchains ?? [];
  }

  async introduction(): Promise<Introductions> {
    return (await this.settings.get()).introductions;
  }
}
