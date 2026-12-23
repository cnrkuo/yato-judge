import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { ORPCError } from '@orpc/client';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { serveReference } from './cpp-reference.server';
import { startSession } from './session.server';

const api = vi.hoisted(() => ({ contest: { checkReferenceAccess: vi.fn() } }));
vi.mock('./orpc', () => ({ api }));

let dir: string;
const app = new Hono();

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'cpp-reference-test-'));
  for (const [name, text] of Object.entries({
    'book/en/index.html': 'front page',
    'book/en/cpp/container/vector/operator=.html': 'assignment',
    'book/en/cpp/container/vector/~vector.html': 'destructor',
    'book/common/site_modules.css': 'body{margin:0}',
    // Beside the book, not in it.
    'secret.html': 'secret',
  })) {
    const path = join(dir, `${name}.gz`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, gzipSync(text));
  }
  app.get('/reference/*', serveReference(join(dir, 'book')));
  app.all('*', (c) => c.text('passed on'));
});

afterAll(() => {
  rmSync(dir, { recursive: true });
});

beforeEach(() => {
  api.contest.checkReferenceAccess.mockReset().mockResolvedValue({ ok: true });
});

const unzipped = async (response: Response) => gunzipSync(await response.arrayBuffer()).toString();

describe('serveReference', () => {
  it('sends a reader the page, never cached', async () => {
    const response = await app.request('/reference/en/index.html');
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-type': 'text/html; charset=utf-8',
      'content-encoding': 'gzip',
      'cache-control': 'no-store',
    });
    expect(await unzipped(response)).toBe('front page');
  });

  it("lets the reader's own browser keep the styles", async () => {
    const response = await app.request('/reference/common/site_modules.css');
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-type': 'text/css; charset=utf-8',
      'cache-control': 'private, max-age=86400',
    });
  });

  it("asks with the visitor's own session", async () => {
    const cookie = (await startSession('their-token')).split(';')[0] ?? '';
    await app.request('/reference/en/index.html', { headers: { Cookie: cookie } });
    expect(api.contest.checkReferenceAccess.mock.calls).toEqual([
      [undefined, { context: expect.objectContaining({ token: 'their-token' }) }],
    ]);
  });

  it.each([
    ['operator%3D.html', 'assignment'],
    ['operator=.html', 'assignment'],
    ['~vector.html', 'destructor'],
    ['%7Evector.html', 'destructor'],
  ])('finds %s', async (name, text) => {
    expect(await unzipped(await app.request(`/reference/en/cpp/container/vector/${name}`))).toBe(text);
  });

  it('closes between two pages when the contest ends', async () => {
    api.contest.checkReferenceAccess
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new ORPCError('FORBIDDEN'));
    const before = await app.request('/reference/en/index.html');
    const after = await app.request('/reference/en/index.html');
    expect([await unzipped(before), await after.text()]).toEqual(['front page', 'passed on']);
  });

  it.each(['/reference/en/index.html', '/reference/common/site_modules.css'])(
    'sends nothing of %s when the API cannot be reached',
    async (path) => {
      api.contest.checkReferenceAccess.mockRejectedValue(new TypeError('fetch failed'));
      expect(await (await app.request(path)).text()).toBe('passed on');
    },
  );

  it.each([
    '/reference',
    '/reference/en',
    '/reference/en/index.html.gz',
    '/reference/en/index.html.data',
    '/reference/..%2Fsecret.html',
    '/reference/en/%00index.html',
    '/reference/%E0%A4%A',
  ])('passes on %s, which is not in the book', async (path) => {
    expect(await (await app.request(path)).text()).toBe('passed on');
  });
});
