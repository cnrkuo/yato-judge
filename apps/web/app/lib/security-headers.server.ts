import type { MiddlewareHandler } from 'hono';

/**
 * Headers every response gets, as a second line of defence:
 *
 * - no framing by other sites (`frame-ancestors`, and `X-Frame-Options` for
 *   older browsers), so no page can be dressed up for clickjacking;
 * - no MIME sniffing, so a file is only ever what its Content-Type says;
 * - only the origin, not the full URL, in the Referer sent to other sites.
 *
 * The policy restricts framing only. One that limits scripts would need a
 * nonce on every page: React Router's `<Scripts />` writes inline scripts.
 */
export function securityHeaders(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    c.header('Content-Security-Policy', "frame-ancestors 'none'");
    c.header('X-Frame-Options', 'DENY');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  };
}
