import type { Introductions } from '@yato/contract';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../config.js';
import { fake } from '../../testing/fixtures.js';
import type { SiteSettingsRepository } from '../admin/site-settings.repository.js';
import { AboutService } from './about.service.js';
import type { JudgeRepository, JudgeRow } from './judge.repository.js';

function setup(introductions: Introductions = {}, bundled?: JudgeRow) {
  const findByName = vi.fn(async () => bundled);
  const service = new AboutService(
    fake<JudgeRepository>({ findByName }),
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
