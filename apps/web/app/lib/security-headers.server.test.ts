import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { currentNonce } from './csp.server';
import { securityHeaders } from './security-headers.server';

function appWith(dev: boolean) {
  const app = new Hono();
  app.use(securityHeaders(dev));
  app.get('/page', (c) => c.html('<p>A page</p>'));
  app.get('/nonce', (c) => c.text(currentNonce() ?? ''));
  app.get('/moved', (c) => c.redirect('/page'));
  // Built elsewhere, with headers that cannot be changed in place.
  app.get('/relayed', () => Response.redirect('http://judge.test/page'));
  return app;
}

const production = appWith(false);

describe('securityHeaders', () => {
  it.each(['/page', '/moved', '/relayed'])(
    'keeps %s out of frames and sniffing, and its URL out of Referers',
    async (path) => {
      const response = await production.request(path);
      expect(response.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
      expect(response.headers.get('X-Frame-Options')).toBe('DENY');
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    },
  );

  it('limits scripts to this origin and the request nonce the page renders with', async () => {
    const response = await production.request('/nonce');
    const nonce = await response.text();
    expect(nonce).not.toBe('');
    expect(response.headers.get('Content-Security-Policy')).toContain(
      `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`,
    );
  });

  it('uses a new nonce for every request', async () => {
    const [a, b] = await Promise.all([production.request('/nonce'), production.request('/nonce')]);
    expect(await a.text()).not.toBe(await b.text());
  });

  // What the code editor (Monaco, with Shiki's WebAssembly) cannot run without.
  it('lets the code editor start its worker, compile WebAssembly and write its styles', async () => {
    const policy = (await production.request('/page')).headers.get('Content-Security-Policy') ?? '';
    const directives = new Map(policy.split('; ').map((d) => [d.split(' ')[0], d] as const));
    expect(directives.get('worker-src')).toBe("worker-src 'self'");
    expect(directives.get('script-src')).toContain("'wasm-unsafe-eval'");
    // A nonce here would make browsers ignore 'unsafe-inline'.
    expect(directives.get('style-src')).toBe("style-src 'self' 'unsafe-inline'");
    // Vite inlines the small JetBrains Mono subsets into the stylesheet.
    expect(directives.get('font-src')).toBe("font-src 'self' data:");
  });

  it('only restricts framing under the dev server, whose inline scripts carry no nonce', async () => {
    const response = await appWith(true).request('/page');
    expect(response.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'none'");
  });
});
