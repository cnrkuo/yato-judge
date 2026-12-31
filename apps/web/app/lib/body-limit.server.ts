import type { Context, MiddlewareHandler, Next } from 'hono';
import { m } from '~/paraglide/messages';
import { formatBytes } from './files';

/**
 * The problem editor's and package importer's form actions, the only requests
 * that carry files. React Router posts them to `<page>.data` when JavaScript
 * runs, and to the page itself when it does not.
 */
const UPLOAD_PATH = /^\/problems\/(\d+\/edit|import)(\.data)?$/;

export interface BodyLimits {
  /** Largest body any request may have. */
  defaultBytes: number;
  /** Largest upload to the problem editor, for those `mayUpload` admits. */
  uploadBytes: number;
  /** Whether the request's session may upload (is an administrator's); only asked for uploads. */
  mayUpload: (request: Request) => Promise<boolean>;
}

/** The oRPC client reads `/rpc` errors as JSON; a page shows a 413's text on its error page. */
function refuse(c: Context, max: number): Response {
  const limit = formatBytes(max);
  return c.req.path.startsWith('/rpc/')
    ? c.json(
        { code: 'PAYLOAD_TOO_LARGE', status: 413, message: `Request body is too large; the limit is ${limit}` },
        413,
      )
    : c.text(m.error_page_upload_limit({ limit }), 413);
}

/**
 * Lets the request through when its body is at most `max` bytes. A declared
 * Content-Length is trusted (Node's HTTP parser never reads past it); a body
 * without one is read as it arrives, refused as soon as it passes `max`, and
 * otherwise handed on whole.
 */
async function within(max: number, c: Context, next: Next) {
  const request = c.req.raw;
  if (!request.body) return next();
  const declared = request.headers.get('Content-Length');
  if (declared !== null && !request.headers.has('Transfer-Encoding')) {
    return Number(declared) > max ? refuse(c, max) : next();
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) return refuse(c, max);
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  // Built from the parts, not with `new Request(request, …)`: without the
  // global `Request` replaced (react-router-hono-server's default),
  // @hono/node-server's requests are not WHATWG Requests and are refused.
  c.req.raw = new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body,
    // `/rpc` ends its upstream call with it when the browser goes away.
    signal: request.signal,
  });
  return next();
}

/**
 * Refuses oversized request bodies before anything buffers them: form
 * actions read the whole body into memory, and `/rpc` hands it to the API,
 * which does the same. The size is counted as the body arrives, so a body
 * streamed without a Content-Length (`Transfer-Encoding: chunked`) is held
 * to the same limit as one that declares it.
 *
 * Only administrators get the larger upload limit, so a visitor cannot make
 * the site hold more than `defaultBytes` of theirs at a time.
 */
export function limitRequestBodies({ defaultBytes, uploadBytes, mayUpload }: BodyLimits): MiddlewareHandler {
  return async (c, next) => {
    const uploading = c.req.method === 'POST' && UPLOAD_PATH.test(c.req.path) && (await mayUpload(c.req.raw));
    return within(uploading ? uploadBytes : defaultBytes, c, next);
  };
}
