import { ORPCError } from '@orpc/nest';
import type { FastifyInstance } from 'fastify';

/** Largest request bodies, by procedure. */
export interface BodyLimits {
  /** Every procedure not listed below. */
  defaultBytes: number;
  /** `problem.uploadTestdata` and `problem.uploadAttachment`. */
  uploadBytes: number;
  /** `judge.report`: the results of every testcase of a run. */
  judgeReportBytes: number;
}

function limitOf(path: string, limits: BodyLimits): number {
  switch (path) {
    case '/problem/uploadTestdata':
    case '/problem/uploadAttachment':
      return limits.uploadBytes;
    case '/judge/report':
      return limits.judgeReportBytes;
    default:
      return limits.defaultBytes;
  }
}

const MESSAGE = 'Request body is too large';

/**
 * Holds every request body to its procedure's limit. oRPC buffers bodies in
 * memory and has no limit of its own here (its `BodyLimitPlugin` only hooks
 * into its Node adapter, which `@orpc/nest` does not use), and a body sent
 * without a Content-Length (`Transfer-Encoding: chunked`) would otherwise be
 * read for as long as the client keeps sending.
 *
 * A declared Content-Length is checked up front. The bytes are also counted
 * as they are read, the way oRPC's own plugin does it: the `data` event that
 * crosses the limit throws, which surfaces in oRPC's `for await` over the
 * body and becomes a 413, and the connection is closed instead of drained.
 */
export function limitRequestBodies(fastify: FastifyInstance, limits: BodyLimits): void {
  fastify.addHook('onRequest', async (request, reply) => {
    const max = limitOf(request.url.split('?', 1)[0] ?? '', limits);
    if (Number(request.headers['content-length'] ?? 0) > max) {
      return reply.code(413).send({ code: 'PAYLOAD_TOO_LARGE', status: 413, message: MESSAGE });
    }

    const body = request.raw;
    const emit = body.emit;
    let received = 0;
    let refused = false;
    body.emit = function (this: typeof body, event: string | symbol, ...args: unknown[]) {
      if (event === 'data') {
        // Whatever still arrives after the refusal is dropped, never thrown again.
        if (refused) return false;
        received += (args[0] as Buffer).length;
        if (received > max) {
          refused = true;
          if (!reply.raw.headersSent) reply.raw.setHeader('Connection', 'close');
          throw new ORPCError('PAYLOAD_TOO_LARGE', { message: MESSAGE });
        }
      }
      return emit.call(this, event, ...args);
    } as typeof body.emit;
  });
}
