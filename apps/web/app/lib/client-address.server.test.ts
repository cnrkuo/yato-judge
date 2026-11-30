import { setTimeout } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { clientAddress, currentClientAddress, withClientAddress } from './client-address.server';

describe('clientAddress', () => {
  it.each([
    ['198.51.100.9', '203.0.113.7', '198.51.100.9'],
    ['127.0.0.1', '203.0.113.7', '203.0.113.7'],
    ['::ffff:172.18.0.1', '203.0.113.7', '203.0.113.7'],
    ['127.0.0.1', '6.6.6.6, 203.0.113.7', '203.0.113.7'],
    ['127.0.0.1', '203.0.113.7, 10.0.0.2', '203.0.113.7'],
    ['127.0.0.1', '10.1.2.3', '10.1.2.3'],
    ['127.0.0.1', 'unknown', '127.0.0.1'],
    ['127.0.0.1', undefined, '127.0.0.1'],
    ['::ffff:198.51.100.9', undefined, '198.51.100.9'],
  ])('from peer %s with X-Forwarded-For %s is %s', (peer, forwardedFor, expected) => {
    expect(clientAddress(peer, forwardedFor)).toBe(expected);
  });
});

describe('withClientAddress', () => {
  it('keeps the address current across awaits', async () => {
    await withClientAddress('203.0.113.7', async () => {
      await setTimeout(1);
      expect(currentClientAddress()).toBe('203.0.113.7');
    });
    expect(currentClientAddress()).toBeUndefined();
  });
});
