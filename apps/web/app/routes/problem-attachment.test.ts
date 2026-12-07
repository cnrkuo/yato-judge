import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loader } from './problem-attachment';

const api = vi.hoisted(() => ({ problem: { getAttachment: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

async function download(name: string) {
  api.problem.getAttachment.mockResolvedValue(new File(['data'], name));
  return loader({
    request: new Request(`http://judge.test/problems/3/attachments/${name}`),
    params: { id: '3', name },
  } as unknown as Parameters<typeof loader>[0]);
}

beforeEach(() => {
  api.problem.getAttachment.mockReset();
});

describe('problem attachment loader', () => {
  it.each([
    ['figure.PNG', 'image/png'],
    ['statement.pdf', 'application/pdf'],
    ['notes.txt', 'text/plain; charset=utf-8'],
  ])('shows %s in the browser as %s', async (name, type) => {
    const response = await download(name);
    expect([response.headers.get('Content-Type'), response.headers.get('Content-Disposition')]).toEqual([
      type,
      `inline; filename="${name}"`,
    ]);
  });

  it.each(['page.html', 'drawing.svg', 'README'])('downloads %s instead of rendering it', async (name) => {
    const response = await download(name);
    expect([response.headers.get('Content-Type'), response.headers.get('Content-Disposition')]).toEqual([
      'application/octet-stream',
      `attachment; filename="${name}"`,
    ]);
  });

  it('streams the file with its length', async () => {
    const response = await download('notes.txt');
    expect([await response.text(), response.headers.get('Content-Length')]).toEqual(['data', '4']);
  });
});
