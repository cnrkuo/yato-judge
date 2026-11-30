import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { action } from './rpc';

/** Stands in for the API: answers every call with `{}` and records its path. */
let api: Server;
const relayed: string[] = [];

beforeAll(async () => {
  api = createServer((request, response) => {
    relayed.push(request.url ?? '');
    request.resume().on('end', () => response.writeHead(200, { 'Content-Type': 'application/json' }).end('{}'));
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  process.env.API_URL = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});

afterAll(() => new Promise((resolve) => api.close(resolve)));

const call = (procedure: string) =>
  action({
    request: new Request(`http://judge.test/rpc/${procedure}`, { method: 'POST', body: '{}' }),
    params: { '*': procedure },
  } as never);

describe('the /rpc gateway', () => {
  it.each(['problem/uploadTestdata', 'problem/uploadAttachment'])(
    'does not relay %s: uploads go through the problem editor',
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
});
