import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withLocale } from '~/lib/locale.server';
import { loader } from './about';

const api = vi.hoisted(() => ({ about: { toolchains: vi.fn(), introduction: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const open = (request = new Request('http://judge.test/about')) =>
  loader({ request } as unknown as Parameters<typeof loader>[0]);

beforeEach(() => {
  api.about.toolchains.mockReset().mockResolvedValue([]);
  api.about.introduction.mockReset().mockResolvedValue({});
});

describe('about loader', () => {
  it('AboutLoader_WhenJudgeReportChanges_ReturnsLatestToolchains', async () => {
    const original = [{ name: 'GCC', version: '1.0.0', standard: 'C11' }];
    const updated = [{ name: 'GCC', version: '2.0.0', standard: 'C11' }];
    api.about.toolchains.mockResolvedValueOnce(original).mockResolvedValueOnce(updated);

    expect([await open(), await open()]).toEqual([
      { toolchains: original, prose: null },
      { toolchains: updated, prose: null },
    ]);
  });

  it('AboutLoader_WithLocalizedMarkdown_RendersIntroductionInRequestLocale', async () => {
    api.about.introduction.mockResolvedValue({ en: '**Hello**', 'zh-TW': '**你好**' });
    const request = new Request('http://judge.test/about', { headers: { 'accept-language': 'zh-TW' } });

    const result = await withLocale(request, () => open(request));
    expect(result.prose).toContain('<strong>你好</strong>');
  });
});
