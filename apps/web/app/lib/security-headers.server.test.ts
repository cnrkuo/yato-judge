import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { securityHeaders } from './security-headers.server';

const app = new Hono();
app.use(securityHeaders());
app.get('/page', (c) => c.html('<p>A page</p>'));
app.get('/moved', (c) => c.redirect('/page'));
// Built elsewhere, with headers that cannot be changed in place.
app.get('/relayed', () => Response.redirect('http://judge.test/page'));

describe('securityHeaders', () => {
  it.each(['/page', '/moved', '/relayed'])(
    'keeps %s out of frames and sniffing, and its URL out of Referers',
    async (path) => {
      const response = await app.request(path);
      expect(response.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'none'");
      expect(response.headers.get('X-Frame-Options')).toBe('DENY');
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    },
  );
});
