import { STATUS_CODES } from 'node:http';
import type { MiddlewareHandler } from 'hono';
import { hasErrorPage } from '~/components/error-page';
import { setDocumentCacheControl } from './document-cache-control.server';

/** The methods that React Router hands to a page's action. */
const ACTION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * An error as problem details (RFC 9457). `about:blank` means that the status
 * says it all, so the title is the status's official name.
 */
export function problem(request: Request, status: number, detail?: string, headers = new Headers()): Response {
  if (status === 405) {
    // React Router says 405 to every other method too, but 405 is for one that
    // some page takes, and has to name those that this page takes (RFC 9110,
    // sections 9.1 and 15.5.6).
    if (ACTION_METHODS.has(request.method)) headers.set('Allow', 'GET, HEAD');
    else status = 501;
  }
  setDocumentCacheControl(headers);
  headers.set('Content-Type', 'application/problem+json');
  return new Response(JSON.stringify({ type: 'about:blank', title: STATUS_CODES[status], status, detail }), {
    status,
    headers,
  });
}

/**
 * Gives problem details also for the errors that React Router answers without
 * entry.server: a download that fails, and a form from another site. The rest
 * stays: pages, and what this site's own scripts read, which is page data and
 * the answers to API calls.
 */
export function problemDetails(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    const { status, headers } = c.res;
    if (status < 400 || hasErrorPage(status)) return;
    if (/^(text\/html|application\/problem\+json)/.test(headers.get('Content-Type') ?? '')) return;
    if (headers.has('X-Remix-Response') || c.req.path.startsWith('/rpc/')) return;
    c.res = problem(c.req.raw, status);
  };
}
