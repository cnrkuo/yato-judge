import { setTimeout } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('clientAddress with TRUSTED_PROXIES', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("takes a lab machine's own address, not one it writes into X-Forwarded-For itself", () => {
    vi.stubEnv('TRUSTED_PROXIES', '127.0.0.1');
    // The reverse proxy on 127.0.0.1 appends the real address after what the student sent.
    expect(clientAddress('127.0.0.1', '192.168.222.28, 192.168.222.27')).toBe('192.168.222.27');
    // A student reaching the web server directly is not a proxy.
    expect(clientAddress('192.168.222.27', '192.168.222.28')).toBe('192.168.222.27');
  });

  it('reads networks and several entries, separated by commas or spaces', () => {
    vi.stubEnv('TRUSTED_PROXIES', '127.0.0.1, 172.16.0.0/12 ::1');
    expect(clientAddress('::ffff:172.18.0.1', '203.0.113.7')).toBe('203.0.113.7');
    expect(clientAddress('::1', '203.0.113.7')).toBe('203.0.113.7');
    expect(clientAddress('10.0.0.5', '203.0.113.7')).toBe('10.0.0.5');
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
