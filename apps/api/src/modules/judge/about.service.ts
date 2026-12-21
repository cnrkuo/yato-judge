import { posix } from 'node:path';
import { Injectable } from '@nestjs/common';
import { type AboutMachine, type Introductions, LANGUAGES } from '@yato/contract';
import { SiteSettingsRepository } from '../admin/site-settings.repository.js';
import { JudgeRepository } from './judge.repository.js';
import { isJudgeOnline } from './judge-online.js';

/** The most machines `AboutMachineSchema`'s list accepts. */
const MAX_MACHINES = 256;

/** Public information about this site: its introduction and the judge machines serving it. */
@Injectable()
export class AboutService {
  constructor(
    private readonly judges: JudgeRepository,
    private readonly settings: SiteSettingsRepository,
  ) {}

  /** Enabled machines that have reported, online ones first (at most the 256 the contract allows), each with the variants it announces. */
  async machines(now = new Date()): Promise<AboutMachine[]> {
    const rows = (await this.judges.list()).flatMap((row) =>
      row.enabled && row.lastSeenAt ? [{ ...row, lastSeenAt: row.lastSeenAt }] : [],
    );
    return rows
      .map((row) => ({
        name: row.name,
        online: isJudgeOnline(row.lastSeenAt, now),
        lastSeenAt: row.lastSeenAt.toISOString(),
        variants: LANGUAGES.filter((id) => row.languages.includes(id)).map((language) => {
          const report = row.variants.find((v) => v.language === language);
          const [program, ...args] = report?.compile ?? [];
          return {
            ...report,
            language,
            ...(program === undefined ? {} : { compile: [posix.basename(program) || program, ...args] }),
          };
        }),
      }))
      .sort((a, b) => Number(b.online) - Number(a.online) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .slice(0, MAX_MACHINES);
  }

  async introduction(): Promise<Introductions> {
    return (await this.settings.get()).introductions;
  }
}
