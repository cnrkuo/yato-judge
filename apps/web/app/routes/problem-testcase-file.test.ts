import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loader } from './problem-testcase-file';

const api = vi.hoisted(() => ({ problem: { getTestcaseFile: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const download = (file: string) =>
  loader({
    request: new Request(`http://judge.test/problems/3/testcases/8/${file}`),
    params: { id: '3', testcaseId: '8', file },
  } as unknown as Parameters<typeof loader>[0]);

beforeEach(() => {
  api.problem.getTestcaseFile.mockReset().mockResolvedValue(new File(['1 2\n'], '8.in'));
});

describe('testcase file loader', () => {
  it.each([
    ['input', 'input'],
    ['answer', 'output'],
  ])('fetches the %s as the testcase %s', async (file, kind) => {
    await download(file);
    expect(api.problem.getTestcaseFile.mock.calls[0]?.[0]).toEqual({ problemId: 3, testcaseId: 8, kind });
  });

  it('answers 404 for any other file, without asking the API', async () => {
    const thrown = await download('checker').catch((error: unknown) => error);
    expect([(thrown as Response).status, api.problem.getTestcaseFile.mock.calls.length]).toEqual([404, 0]);
  });

  it('always downloads, and keeps the data out of shared caches', async () => {
    const response = await download('input');
    expect({
      type: response.headers.get('Content-Type'),
      disposition: response.headers.get('Content-Disposition'),
      cache: response.headers.get('Cache-Control'),
    }).toEqual({
      type: 'application/octet-stream',
      disposition: `attachment; filename="8.in"; filename*=UTF-8''8.in`,
      cache: 'private, no-store',
    });
  });
});
