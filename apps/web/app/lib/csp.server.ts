import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

/** The nonce of the request being served, so entry.server can read it without it being passed down. */
const storage = new AsyncLocalStorage<string>();

/** A fresh, unguessable nonce (128 bits, base64): one per request, never reused. */
export function newNonce(): string {
  return randomBytes(16).toString('base64');
}

/** Runs `next` (and everything it awaits) with `nonce` as the current request's nonce. */
export function withNonce<T>(nonce: string, next: () => T): T {
  return storage.run(nonce, next);
}

/** The nonce of the request being served; `undefined` outside `withNonce`. */
export function currentNonce(): string | undefined {
  return storage.getStore();
}

/**
 * The page's Content-Security-Policy for a request whose inline scripts carry
 * `nonce`:
 *
 * - scripts: this origin's files, and the inline ones React Router writes
 *   (they carry the nonce). `'wasm-unsafe-eval'` lets Shiki's Oniguruma
 *   engine compile its WebAssembly module in the code editor; it does not
 *   allow `eval`.
 * - workers: stated on its own. Monaco starts its worker from this origin,
 *   and workers fall back to `script-src`, which a nonce policy may narrow.
 * - styles: `'unsafe-inline'`, because Monaco and KaTeX write `<style>`
 *   elements and `style` attributes at run time, which cannot carry a nonce.
 *   It must stay out of any directive that has a nonce: browsers ignore it
 *   there. Styles cannot run code, so scripts stay the line that matters.
 * - fonts: this origin's files, and the small ones Vite inlines into the
 *   stylesheet as `data:` URIs (the JetBrains Mono subsets).
 * - images: any HTTPS host, since rendered Markdown and avatars link them.
 */
export function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`,
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: https:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
