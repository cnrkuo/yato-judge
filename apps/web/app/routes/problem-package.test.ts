import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loader } from './problem-package';

const api = vi.hoisted(() => ({ problem: { exportPackage: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

beforeEach(() => {
  api.problem.exportPackage.mockReset();
});

describe('problem package download', () => {
  it('streams the package as problem-<id>.zip', async () => {
    api.problem.exportPackage.mockResolvedValue(
      new File(['PK\u0003\u0004'], 'problem-3.zip', { type: 'application/zip' }),
    );
    const response = await loader({
      request: new Request('http://judge.test/problems/3/package.zip'),
      params: { id: '3' },
    } as unknown as Parameters<typeof loader>[0]);
    expect([
      response.headers.get('Content-Type'),
      response.headers.get('Content-Disposition'),
      response.headers.get('Content-Length'),
    ]).toEqual(['application/zip', 'attachment; filename="problem-3.zip"', '4']);
    expect(await response.text()).toBe('PK\u0003\u0004');
    expect(api.problem.exportPackage.mock.calls[0]?.[0]).toEqual({ problemId: 3 });
  });
});
