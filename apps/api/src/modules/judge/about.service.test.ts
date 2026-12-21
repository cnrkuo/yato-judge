import type { Introductions } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { fake } from '../../testing/fixtures.js';
import type { SiteSettingsRepository } from '../admin/site-settings.repository.js';
import { AboutService } from './about.service.js';
import type { JudgeRepository, JudgeRow } from './judge.repository.js';

function setup(introductions: Introductions = {}, rows: JudgeRow[] = []) {
  const service = new AboutService(
    fake<JudgeRepository>({ list: async () => rows }),
    fake<SiteSettingsRepository>({
      get: async () => ({ ipRestriction: false, introductions }),
    }),
  );
  return { service };
}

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
  variants: [],
  createdAt: new Date(0),
  ...over,
});

const machinesOf = (rows: JudgeRow[]) => setup({}, rows).service.machines(NOW);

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

  it('AboutService_machines_ProgramWithoutABasename_KeepsTheProgramAsGiven', async () => {
    const [machine] = await machinesOf([
      judgeRow({ languages: ['cpp'], variants: [{ language: 'cpp', compile: ['/', '-O2'] }] }),
    ]);
    expect(machine?.variants[0]?.compile).toEqual(['/', '-O2']);
  });

  it('AboutService_machines_AbsolutePathArguments_ShowOnlyTheirFileNames', async () => {
    const compile = ['/usr/bin/env', 'CC=1', '/opt/gcc-14/bin/g++', '-I/opt/lab/include', '/srv/box/main.cpp'];
    const [machine] = await machinesOf([judgeRow({ languages: ['cpp'], variants: [{ language: 'cpp', compile }] })]);
    expect(machine?.variants[0]?.compile).toEqual(['env', 'CC=1', 'g++', '-I/opt/lab/include', 'main.cpp']);
  });

  it('AboutService_machines_MoreMachinesThanTheContractAllows_ListsOnlyTheFirst256', async () => {
    const rows = Array.from({ length: 300 }, (_, i) => judgeRow({ id: i, name: `lab-${String(i).padStart(3, '0')}` }));
    expect(await machinesOf(rows)).toHaveLength(256);
  });
});
