/**
 * Keeps a rendered document out of caches, unless the route's `headers`
 * export already chose a Cache-Control header.
 */
export function setDocumentCacheControl(headers: Headers): void {
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'private, no-store');
  }
}
