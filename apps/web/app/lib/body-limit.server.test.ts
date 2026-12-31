import type { AddressInfo } from 'node:net';
import { type ServerType, serve } from '@hono/node-server';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { limitRequestBodies } from './body-limit.server';
import { withLocale } from './locale.server';

const DEFAULT_BYTES = 1024;
const UPLOAD_BYTES = 4096;

/**
 * A site whose every POST echoes the body it was given, served over HTTP by
 * @hono/node-server as in production, and like react-router-hono-server
 * without replacing the global `Request`: requests are then node-server's
 * own lightweight objects, not the WHATWG `Request` that `app.request()`
 * would build. Requests with `X-Admin: yes` come from an administrator.
 */
let server: ServerType;
let origin: string;

beforeAll(async () => {
  const app = new Hono();
  // Before it on the site, too (server.ts).
  app.use((c, next) => withLocale(c.req.raw, next));
  app.use(
    limitRequestBodies({
      defaultBytes: DEFAULT_BYTES,
      uploadBytes: UPLOAD_BYTES,
      mayUpload: async (request) => request.headers.get('X-Admin') === 'yes',
    }),
  );
  app.post('*', async (c) => c.body(await c.req.arrayBuffer()));
  await new Promise<void>((resolve) => {
    server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1', overrideGlobalObjects: false }, () => resolve());
  });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** `size` bytes of a recognisable pattern. */
const bytes = (size: number) => Uint8Array.from({ length: size }, (_, i) => i % 251);

/**
 * Streams a POST of `body` in small chunks without a Content-Length
 * (`Transfer-Encoding: chunked`). `sent()` tells how much the server has
 * pulled so far.
 */
function post(path: string, body: Uint8Array, { admin = false, language = 'en' } = {}) {
  let offset = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= body.length) return controller.close();
      const chunk = body.subarray(offset, offset + 16 * 1024);
      offset += chunk.length;
      controller.enqueue(chunk);
    },
  });
  const response = fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { 'Accept-Language': language, ...(admin && { 'X-Admin': 'yes' }) },
    body: stream,
    duplex: 'half',
  } as RequestInit);
  return { response, sent: () => offset };
}

describe('limitRequestBodies', () => {
  it('refuses a streamed body over the default limit, in the form the oRPC client reads', async () => {
    const response = await post('/rpc/problem/list', bytes(2048)).response;
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', status: 413 });
  });

  it.each([
    ['en', 'The upload is larger than the limit of 1.0 KB. Make it smaller, then send it again.'],
    ['zh-TW', '上傳內容超過 1.0 KB 的上限。請縮小後再送出。'],
  ])('gives a page the limit and the way out, in the language of the visitor: %s', async (language, text) => {
    const response = await post('/problems/7.data', bytes(2048), { language }).response;
    expect([response.status, await response.text()]).toEqual([413, text]);
  });

  it('stops reading a body far over the limit instead of taking it all in', async () => {
    const total = 64 * 1024 * 1024;
    const request = post('/rpc/problem/list', new Uint8Array(total));
    const status = await request.response.then(
      (response) => response.status,
      () => 'connection closed',
    );
    expect([413, 'connection closed']).toContain(status);
    expect(request.sent()).toBeLessThan(total / 8);
  });

  it('passes a streamed body within the limit on unchanged', async () => {
    const body = bytes(512);
    const response = await post('/rpc/problem/list', body).response;
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(body);
  });

  // React Router posts to `<page>.data` when JavaScript runs, to the page itself otherwise.
  it.each(['/problems/7/edit', '/problems/7/edit.data'])('lets administrators upload more to %s', async (path) => {
    const body = bytes(3072);
    const response = await post(path, body, { admin: true }).response;
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(body);
  });

  it.each(['/problems/import', '/problems/import.data'])('lets administrators upload a package to %s', async (path) => {
    const body = bytes(3072);
    const response = await post(path, body, { admin: true }).response;
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(body);
  });

  it.each(['/problems/import', '/problems/import.data'])(
    'refuses a package import from a guest at %s',
    async (path) => {
      const response = await post(path, bytes(3072)).response;
      expect(response.status).toBe(413);
    },
  );

  it('holds everyone else to the default limit in the problem editor', async () => {
    const response = await post('/problems/7/edit.data', bytes(3072)).response;
    expect(response.status).toBe(413);
  });

  it('caps uploads at the upload limit', async () => {
    const response = await post('/problems/7/edit.data', bytes(8192), { admin: true }).response;
    expect(response.status).toBe(413);
  });

  it('keeps the default limit on the other problem pages', async () => {
    const response = await post('/problems/7.data', bytes(3072), { admin: true }).response;
    expect(response.status).toBe(413);
  });
});
