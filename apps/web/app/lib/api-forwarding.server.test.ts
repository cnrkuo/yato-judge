import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withClientAddress } from './client-address.server';

/** Stands in for the API: answers every call with `null` (a guest's `auth.me`) and records what vouches for the visitor. */
let server: Server;
let forwardedFor: (string | undefined)[];
let proxySecrets: (string | undefined)[];
let apiServer: typeof import('./api.server');

beforeAll(async () => {
  server = createServer((request, response) => {
    forwardedFor.push(request.headers['x-forwarded-for'] as string | undefined);
    proxySecrets.push(request.headers['x-proxy-secret'] as string | undefined);
    request.resume().on('end', () => response.writeHead(200, { 'Content-Type': 'application/json' }).end('null'));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  // The API client reads its URL when first imported.
  vi.stubEnv('API_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  apiServer = await import('./api.server');
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  forwardedFor = [];
  proxySecrets = [];
});

const request = new Request('http://judge.test/');

describe('server-side API calls', () => {
  it("tell the API the visitor's address", async () => {
    const { api, as } = apiServer;
    await withClientAddress('203.0.113.7', async () => api.auth.me(undefined, await as(request)));
    expect(forwardedFor).toEqual(['203.0.113.7']);
  });

  it('send PROXY_SECRET with the address, so the API believes it', async () => {
    const { api, as } = apiServer;
    vi.stubEnv('PROXY_SECRET', 'a-proxy-secret-of-forty-characters-00000');
    await withClientAddress('203.0.113.7', async () => api.auth.me(undefined, await as(request)));
    vi.stubEnv('PROXY_SECRET', '');
    await withClientAddress('203.0.113.7', async () => api.auth.me(undefined, await as(request)));
    expect(proxySecrets).toEqual(['a-proxy-secret-of-forty-characters-00000', undefined]);
  });

  it('send no address outside a request', async () => {
    const { api, as } = apiServer;
    await api.auth.me(undefined, await as(request));
    expect(forwardedFor).toEqual([undefined]);
  });
});
