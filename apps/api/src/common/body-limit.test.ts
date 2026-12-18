import type { AddressInfo } from 'node:net';
import { Controller, HttpCode, HttpException, Module, Post, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type NestNodeApplication, NodeAdapter, type NodeRequest } from '@nestjs/platform-node';
import { ORPCError } from '@orpc/nest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { limitRequestBodies } from './body-limit.js';

const LIMITS = { defaultBytes: 1024, uploadBytes: 4096, judgeReportBytes: 2048 };

/** Reads the body the way oRPC does, and answers an `ORPCError` with its status, as oRPC would. */
@Controller()
class SinkController {
  @Post('*path')
  @HttpCode(200)
  async sink(@Req() request: NodeRequest) {
    let received = 0;
    try {
      for await (const chunk of request) received += (chunk as Buffer).length;
    } catch (error) {
      if (error instanceof ORPCError) throw new HttpException(error.message, error.status);
      throw error;
    }
    return { received };
  }
}

@Module({ controllers: [SinkController] })
class SinkModule {}

let app: NestNodeApplication;
let origin: string;

beforeAll(async () => {
  const adapter = new NodeAdapter();
  // As in main.ts: bodies are left to the handler, which oRPC reads with `for await`.
  app = await NestFactory.create<NestNodeApplication>(SinkModule, adapter, { bodyParser: false, logger: false });
  limitRequestBodies(adapter, LIMITS);
  await app.listen(0, '127.0.0.1');
  origin = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
});

afterAll(() => app.close());

/**
 * Streams a POST of `size` bytes in small chunks without a Content-Length
 * (`Transfer-Encoding: chunked`). `sent()` tells how many the server has
 * pulled so far.
 */
function post(path: string, size: number) {
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= size) return controller.close();
      const chunk = new Uint8Array(Math.min(16 * 1024, size - offset));
      offset += chunk.length;
      controller.enqueue(chunk);
    },
  });
  const response = fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    duplex: 'half',
  } as RequestInit);
  return { response, sent: () => offset };
}

describe('limitRequestBodies', () => {
  it('refuses a chunked body over the limit', async () => {
    const response = await post('/problem/list', 2048).response;
    expect(response.status).toBe(413);
  });

  it('stops reading a body far over the limit instead of taking it all in', async () => {
    const total = 64 * 1024 * 1024;
    const request = post('/problem/list', total);
    const status = await request.response.then(
      (response) => response.status,
      () => 'connection closed',
    );
    expect([413, 'connection closed']).toContain(status);
    expect(request.sent()).toBeLessThan(total / 8);
  });

  it.each([
    ['/problem/list', 512, 200],
    ['/problem/uploadTestdata', 3072, 200],
    ['/problem/uploadAttachment', 3072, 200],
    ['/problem/importPackage', 3072, 200],
    ['/problem/uploadTestdata?x=1', 3072, 200],
    ['/problem/uploadTestdata', 8192, 413],
    ['/problem/importPackage', 8192, 413],
    ['/judge/report', 1536, 200],
    ['/judge/report', 3072, 413],
    ['/judge/progress', 1536, 413],
  ])('POST %s with %i bytes answers %i', async (path, size, status) => {
    const response = await post(path, size).response;
    expect(response.status).toBe(status);
    if (status === 200) expect(await response.json()).toEqual({ received: size });
  });
});
