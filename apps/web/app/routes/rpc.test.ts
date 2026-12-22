import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withClientAddress } from '~/lib/client-address.server';
import { startSession } from '~/lib/session.server';
import { action, loader } from './rpc';

/** Stands in for the API: answers every call with `{}` and records its path and headers. */
let api: Server;
const relayed: string[] = [];
const received: IncomingHttpHeaders[] = [];

beforeAll(async () => {
  api = createServer((request, response) => {
    relayed.push(request.url ?? '');
    received.push(request.headers);
    request.resume().on('end', () => response.writeHead(200, { 'Content-Type': 'application/json' }).end('{}'));
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  process.env.API_URL = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});

afterAll(() => new Promise((resolve) => api.close(resolve)));

const call = (procedure: string, headers: HeadersInit = {}) =>
  action({
    request: new Request(`http://judge.test/rpc/${procedure}`, { method: 'POST', headers, body: '{}' }),
    params: { '*': procedure },
  } as never);

describe('the /rpc gateway', () => {
  it.each(['problem/uploadTestdata', 'problem/uploadAttachment', 'problem/importPackage'])(
    'does not relay %s: files go through form actions',
    async (procedure) => {
      const response = await call(procedure);
      expect(response.status).toBe(404);
      expect(relayed).not.toContain(`/${procedure}`);
    },
  );

  it("relays the problem namespace's other procedures", async () => {
    const response = await call('problem/listAttachments');
    expect(response.status).toBe(200);
    expect(relayed).toContain('/problem/listAttachments');
  });

  it("relays the caller's address to the API", async () => {
    await withClientAddress('203.0.113.7', () => call('problem/listAttachments'));
    expect(received.at(-1)?.['x-forwarded-for']).toBe('203.0.113.7');
  });

  it('never passes on an X-Forwarded-For the browser sent', async () => {
    await withClientAddress('203.0.113.7', () => call('problem/listAttachments', { 'X-Forwarded-For': '6.6.6.6' }));
    expect(received.at(-1)?.['x-forwarded-for']).toBe('203.0.113.7');
  });

  it('vouches for the address with PROXY_SECRET, which no browser can send in its stead', async () => {
    process.env.PROXY_SECRET = 'a-proxy-secret-of-forty-characters-00000';
    await withClientAddress('203.0.113.7', () => call('problem/listAttachments', { 'X-Proxy-Secret': 'forged' }));
    expect(received.at(-1)?.['x-proxy-secret']).toBe('a-proxy-secret-of-forty-characters-00000');

    delete process.env.PROXY_SECRET;
    await withClientAddress('203.0.113.7', () => call('problem/listAttachments', { 'X-Proxy-Secret': 'forged' }));
    expect(received.at(-1)?.['x-proxy-secret']).toBeUndefined();
  });

  it("relays the visitor's User-Agent to the API", async () => {
    await call('problem/listAttachments', { 'User-Agent': 'Firefox/146.0' });
    expect(received.at(-1)?.['user-agent']).toBe('Firefox/146.0');
  });

  it('relays only the first 512 characters of a longer User-Agent', async () => {
    await call('problem/listAttachments', { 'User-Agent': `${'a'.repeat(512)}b` });
    expect(received.at(-1)?.['user-agent']).toBe('a'.repeat(512));
  });
});

describe('the /rpc gateway, what it refuses', () => {
  it.each([
    'auth/login',
    'auth/listSessions',
    'auth/endSession',
    'auth/endAllSessions',
    'judge/poll',
    'problem/list/../../auth/login',
    'problem',
  ])('does not relay %s', async (procedure) => {
    const before = relayed.length;
    const response = await call(procedure);
    expect([response.status, relayed.length]).toEqual([404, before]);
  });

  it("does not relay a call from another site's page", async () => {
    const before = relayed.length;
    const response = await call('problem/list', { Origin: 'https://evil.example', Host: 'judge.test' });
    expect([response.status, relayed.length]).toEqual([403, before]);
  });

  it('answers anything but a POST with 405', () => {
    expect(loader().status).toBe(405);
  });
});

describe('the /rpc gateway, the session', () => {
  it("relays a call from the site's own page", async () => {
    const response = await call('problem/list', { Origin: 'http://judge.test', Host: 'judge.test' });
    expect(response.status).toBe(200);
  });

  it('turns the session cookie into the bearer token', async () => {
    await call('problem/list', { Cookie: await startSession('tok-1'), Authorization: 'Bearer forged' });
    expect(received.at(-1)?.authorization).toBe('Bearer tok-1');
  });

  it('never passes on credentials the browser sent itself', async () => {
    await call('problem/list', { Authorization: 'Bearer forged' });
    expect(received.at(-1)?.authorization).toBeUndefined();
  });
});
