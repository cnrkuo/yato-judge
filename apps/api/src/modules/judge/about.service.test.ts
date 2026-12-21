import type { Introductions } from '@yato/contract';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../config.js';
import { fake } from '../../testing/fixtures.js';
import type { SiteSettingsRepository } from '../admin/site-settings.repository.js';
import { AboutService } from './about.service.js';
import type { JudgeRepository, JudgeRow } from './judge.repository.js';

function setup(introductions: Introductions = {}, bundled?: JudgeRow, rows: JudgeRow[] = []) {
  const findByName = vi.fn(async () => bundled);
  const service = new AboutService(
    fake<JudgeRepository>({ findByName, list: async () => rows }),
    fake<SiteSettingsRepository>({
      get: async () => ({ ipRestriction: false, introductions }),
    }),
  );
  return { service, findByName };
}

describe('AboutService.defaultToolchains', () => {
  afterEach(() => {
    config.bundledJudgeName = 'bundled';
  });

  it("returns the configured bundled judge's latest manifest", async () => {
    const toolchains = [{ name: 'gcc', version: '15.2', standard: 'c++23' }];
    config.bundledJudgeName = 'lab-judge';
    const { service, findByName } = setup({}, { toolchains } as JudgeRow);
    expect(await service.defaultToolchains()).toEqual(toolchains);
    expect(findByName).toHaveBeenCalledWith('lab-judge');
  });

  it('returns an empty manifest when the bundled judge is missing', async () => {
    expect(await setup().service.defaultToolchains()).toEqual([]);
  });
});

describe('AboutService.introduction', () => {
  it('publicly reads the persisted locale introductions', async () => {
    const introductions = { en: 'Welcome', 'zh-TW': '歡迎' };
    expect(await setup(introductions).service.introduction()).toEqual(introductions);
  });

  it('returns an empty locale map when no introduction was saved', async () => {
    expect(await setup().service.introduction()).toEqual({});
  });
});

const NOW = new Date('2026-12-21T12:00:00Z');
const secondsAgo = (n: number) => new Date(NOW.getTime() - n * 1000);

const judgeRow = (over: Partial<JudgeRow> = {}): JudgeRow => ({
  id: 1,
  name: 'lab-1',
  tokenHash: 'hash',
  enabled: true,
  lastSeenAt: secondsAgo(5),
  languages: [],
  toolchains: [],
  variants: [],
  createdAt: new Date(0),
  ...over,
});

const machinesOf = (rows: JudgeRow[]) => setup({}, undefined, rows).service.machines(NOW);

describe('AboutService.machines', () => {
  it('AboutService_machines_ListsOnlyEnabledMachinesThatHaveReported', async () => {
    const machines = await machinesOf([
      judgeRow({ id: 1, name: 'shown' }),
      judgeRow({ id: 2, name: 'disabled', enabled: false }),
      judgeRow({ id: 3, name: 'silent', lastSeenAt: null }),
    ]);
    expect(machines.map((m) => m.name)).toEqual(['shown']);
  });

  it('AboutService_machines_PutsOnlineMachinesFirstThenOrdersByName', async () => {
    const machines = await machinesOf([
      judgeRow({ id: 1, name: 'lab-2', lastSeenAt: secondsAgo(3600) }),
      judgeRow({ id: 2, name: 'bundled', lastSeenAt: secondsAgo(5) }),
      judgeRow({ id: 3, name: 'lab-1', lastSeenAt: secondsAgo(5) }),
    ]);
    expect(machines.map((m) => [m.name, m.online])).toEqual([
      ['bundled', true],
      ['lab-1', true],
      ['lab-2', false],
    ]);
  });

  it('AboutService_machines_JoinsEachAnnouncedVariantWithItsReportInCatalogOrder', async () => {
    const [machine] = await machinesOf([
      judgeRow({
        languages: ['py3', 'cpp'],
        variants: [{ language: 'cpp', toolchain: 'GCC', version: '14.2.0', compile: ['/usr/bin/g++', '-O2'] }],
      }),
    ]);
    expect(machine?.variants).toEqual([
      { language: 'cpp', toolchain: 'GCC', version: '14.2.0', compile: ['g++', '-O2'] },
      { language: 'py3' },
    ]);
  });

  it('AboutService_machines_DropsVariantIdsThisApiDoesNotKnow', async () => {
    const [machine] = await machinesOf([judgeRow({ languages: ['cpp', 'cobol'] })]);
    expect(machine?.variants.map((v) => v.language)).toEqual(['cpp']);
  });
});
