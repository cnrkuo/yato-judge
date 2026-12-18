import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loader } from './about';

const api = vi.hoisted(() => ({ about: { toolchains: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const open = () =>
  loader({ request: new Request('http://judge.test/about') } as unknown as Parameters<typeof loader>[0]);

beforeEach(() => {
  api.about.toolchains.mockReset();
});

describe('about loader', () => {
  it('AboutLoader_WhenJudgeReportChanges_ReturnsLatestToolchains', async () => {
    const original = [{ name: 'GCC', version: '1.0.0', standard: 'C11' }];
    const updated = [{ name: 'GCC', version: '2.0.0', standard: 'C11' }];
    api.about.toolchains.mockResolvedValueOnce(original).mockResolvedValueOnce(updated);

    expect([await open(), await open()]).toEqual([{ toolchains: original }, { toolchains: updated }]);
  });
});
