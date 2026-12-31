import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { keepForever } from './asset-cache.server';

const app = new Hono()
  .use('/assets/*', keepForever())
  .get('/assets/entry-abc.js', (c) => c.body('export {};', 200, { 'Cache-Control': 'public, max-age=31536000' }));

const cacheControl = async (path: string) => (await app.request(path)).headers.get('Cache-Control');

describe('keepForever', () => {
  it('tells browsers that a file never changes, so a reload does not fetch it again', async () => {
    expect(await cacheControl('/assets/entry-abc.js')).toBe('public, max-age=31536000, immutable');
  });

  it('does not make them remember that a file is missing', async () => {
    expect(await cacheControl('/assets/entry-old.js')).toBeNull();
  });
});
