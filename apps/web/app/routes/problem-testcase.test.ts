import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loader } from './problem-testcase';

const api = vi.hoisted(() => ({ problem: { get: vi.fn(), listTestcases: vi.fn(), previewTestcase: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const file = (text: string, extra: Partial<{ truncated: boolean; binary: boolean }> = {}) => ({
  text,
  truncated: false,
  binary: false,
  ...extra,
});

/** Opens testcase `id` of a problem whose testcases have the ids `ids`. */
function open(id: number, ids: number[], input = file('1 2\n'), output = file('3\n')) {
  api.problem.get.mockResolvedValue({ id: 3, title: 'Sum' });
  api.problem.listTestcases.mockResolvedValue(ids.map((tid) => ({ id: tid })));
  api.problem.previewTestcase.mockResolvedValue({
    testcase: { id, name: String(id), inputSize: input.text.length, outputSize: output.text.length },
    input,
    output,
  });
  return loader({
    request: new Request(`http://judge.test/problems/3/testcases/${id}`),
    params: { id: '3', testcaseId: String(id) },
  } as unknown as Parameters<typeof loader>[0]);
}

beforeEach(() => {
  for (const procedure of Object.values(api.problem)) procedure.mockReset();
});

describe('testcase loader', () => {
  it('links to the testcases before and after this one', async () => {
    const { previous, next, count } = await open(20, [10, 20, 30]);
    expect({ previous, next, count }).toEqual({ previous: 10, next: 30, count: 3 });
  });

  it('has no previous testcase for the first, nor a next one for the last', async () => {
    expect([(await open(10, [10, 20])).previous, (await open(20, [10, 20])).next]).toEqual([null, null]);
  });

  it('highlights text files and leaves binary and empty ones to be downloaded', async () => {
    const { files } = await open(10, [10], file('\0\x01', { binary: true }), file(''));
    expect(files.map(({ kind, html }) => ({ kind, html }))).toEqual([
      { kind: 'input', html: null },
      { kind: 'answer', html: null },
    ]);
  });

  it('says when only the start of a file is shown', async () => {
    const { files } = await open(10, [10], file('1 2', { truncated: true }));
    expect(files[0]).toMatchObject({ truncated: true, html: expect.stringContaining('1 2') });
  });
});
