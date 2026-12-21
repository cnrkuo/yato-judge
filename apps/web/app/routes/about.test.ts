import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withLocale } from '~/lib/locale.server';
import { loader } from './about';

const api = vi.hoisted(() => ({ about: { machines: vi.fn(), introduction: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const open = (request = new Request('http://judge.test/about')) =>
  loader({ request } as unknown as Parameters<typeof loader>[0]);

beforeEach(() => {
  api.about.machines.mockReset().mockResolvedValue([]);
  api.about.introduction.mockReset().mockResolvedValue({});
});

describe('about loader', () => {
  it('AboutLoader_WhenJudgeReportChanges_ReturnsLatestMachines', async () => {
    const original = [{ name: 'lab-1', online: true, lastSeenAt: '2026-12-21T08:00:00.000Z', variants: [] }];
    const updated = [{ ...original[0], online: false }];
    api.about.machines.mockResolvedValueOnce(original).mockResolvedValueOnce(updated);

    expect([await open(), await open()]).toEqual([
      { machines: original, prose: null },
      { machines: updated, prose: null },
    ]);
  });

  it('AboutLoader_WithLocalizedMarkdown_RendersIntroductionInRequestLocale', async () => {
    api.about.introduction.mockResolvedValue({ en: '**Hello**', 'zh-TW': '**你好**' });
    const request = new Request('http://judge.test/about', { headers: { 'accept-language': 'zh-TW' } });

    const result = await withLocale(request, () => open(request));
    expect(result.prose).toContain('<strong>你好</strong>');
  });
});
