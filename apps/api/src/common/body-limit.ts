import type { NodeAdapter } from '@nestjs/platform-node';
import { ORPCError } from '@orpc/nest';

export interface BodyLimits {
  /** Every procedure not listed below. */
  defaultBytes: number;
  /** `problem.uploadTestdata`, `problem.uploadAttachment` and `problem.importPackage`. */
  uploadBytes: number;
  /** `judge.report`: the results of every testcase of a run. */
  judgeReportBytes: number;
}

function limitOf(path: string, limits: BodyLimits): number {
  switch (path) {
    case '/problem/uploadTestdata':
    case '/problem/uploadAttachment':
    case '/problem/importPackage':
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
 * as they are read: every oRPC body reader (text, JSON, files, multipart)
 * reads the request with `for await`, so the request's own async iterator is
 * wrapped, and the chunk that crosses the limit makes it throw. The reader
 * gets the error like any other, and oRPC answers 413; the connection is then
 * closed instead of drained. (Throwing from the `data` event instead is lost
 * on Node 26 when the reader is already waiting for data.)
 */
export function limitRequestBodies(adapter: NodeAdapter, limits: BodyLimits): void {
  // Runs before routing, for every request; the request is the body stream.
  adapter.setOnRequestHook((request, response, done) => {
    const max = limitOf(request.url?.split('?', 1)[0] ?? '', limits);
    if (Number(request.headers['content-length'] ?? 0) > max) {
      response.statusCode = 413;
      response.setHeader('Content-Type', 'application/json');
      // Unread, the body would keep the connection busy; it is not worth draining.
      response.setHeader('Connection', 'close');
      response.end(JSON.stringify({ code: 'PAYLOAD_TOO_LARGE', status: 413, message: MESSAGE }));
      return;
    }

    request[Symbol.asyncIterator] = async function* (): AsyncGenerator<Buffer, undefined> {
      let received = 0;
      // Left open when reading stops early, so the 413 can still be sent.
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        received += (chunk as Buffer).length;
        if (received > max) {
          if (!response.headersSent) response.setHeader('Connection', 'close');
          throw new ORPCError('PAYLOAD_TOO_LARGE', { message: MESSAGE });
        }
        yield chunk;
      }
      return undefined;
    };
    done();
  });
}
