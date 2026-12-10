import type { MiddlewareHandler } from 'hono';
import { contentSecurityPolicy, newNonce, withNonce } from './csp.server';

/**
 * Headers every response gets, as a second line of defence:
 *
 * - no framing by other sites (`frame-ancestors`, and `X-Frame-Options` for
 *   older browsers), so no page can be dressed up for clickjacking;
 * - no MIME sniffing, so a file is only ever what its Content-Type says;
 * - only the origin, not the full URL, in the Referer sent to other sites;
 * - a Content-Security-Policy (see `contentSecurityPolicy`) that limits
 *   scripts to this origin's files and the inline ones carrying a fresh nonce.
 *   The nonce is made here and remembered for the request, so entry.server
 *   can hand it to React Router, whose `<Scripts />` writes inline scripts.
 *
 * Under `vite dev` only framing is restricted: the dev server injects inline
 * scripts and a websocket that no nonce covers.
 */
export function securityHeaders(dev = process.env.NODE_ENV !== 'production'): MiddlewareHandler {
  return async (c, next) => {
    const nonce = newNonce();
    await withNonce(nonce, next);
    c.header('Content-Security-Policy', dev ? "frame-ancestors 'none'" : contentSecurityPolicy(nonce));
    c.header('X-Frame-Options', 'DENY');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  };
}
