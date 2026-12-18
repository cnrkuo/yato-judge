import { describe, expect, it } from 'vitest';
import { setDocumentCacheControl } from './document-cache-control.server';

describe('setDocumentCacheControl', () => {
  it('keeps a rendered page out of browser and shared caches', () => {
    const headers = new Headers();

    setDocumentCacheControl(headers);

    expect(headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('keeps a Cache-Control header the route set', () => {
    const headers = new Headers({ 'Cache-Control': 'private, max-age=60' });

    setDocumentCacheControl(headers);

    expect(headers.get('Cache-Control')).toBe('private, max-age=60');
  });
});
