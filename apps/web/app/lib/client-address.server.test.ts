import { setTimeout } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientAddress, currentClientAddress, withClientAddress } from './client-address.server';

describe('clientAddress', () => {
  it.each([
    ['198.51.100.9', '203.0.113.7', '198.51.100.9'],
    ['127.0.0.1', '203.0.113.7', '203.0.113.7'],
    ['::1', '203.0.113.7', '203.0.113.7'],
    // Unset, only a proxy on this host is believed: a private address may be a lab machine.
    ['::ffff:172.18.0.1', '203.0.113.7', '172.18.0.1'],
    ['192.168.222.27', '192.168.222.28', '192.168.222.27'],
    // A proxy that appends: what the lab machine wrote itself stays to the left of its address.
    ['127.0.0.1', '192.168.222.28, 192.168.222.27', '192.168.222.27'],
    ['127.0.0.1', '6.6.6.6, 203.0.113.7', '203.0.113.7'],
    ['127.0.0.1', '203.0.113.7, 127.0.0.2', '203.0.113.7'],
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

/** Linux's /proc/net/route in a container whose gateway, the Docker host, is 172.18.0.1. */
const ROUTES = [
  'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT',
  'eth0\t00000000\t010012AC\t0003\t0\t0\t0\t00000000\t0\t0\t0',
  'eth0\t000012AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0',
].join('\n');

const files = vi.hoisted(() => ({ readFileSync: vi.fn() }));
vi.mock('node:fs', () => files);

describe('clientAddress with TRUSTED_PROXIES=gateway', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("believes the default gateway, where the Docker host's reverse proxy comes from, and nothing else", () => {
    vi.stubEnv('TRUSTED_PROXIES', 'gateway');
    files.readFileSync.mockReturnValue(ROUTES);
    expect([clientAddress('::ffff:172.18.0.1', '203.0.113.7'), clientAddress('172.18.0.2', '203.0.113.7')]).toEqual([
      '203.0.113.7',
      '172.18.0.2',
    ]);
  });

  it('trusts nothing where there is no route table to read', () => {
    // A different spelling from the test above, so the setting is read again.
    vi.stubEnv('TRUSTED_PROXIES', 'gateway,gateway');
    files.readFileSync.mockImplementation(() => {
      throw new Error('ENOENT');
    });
    expect(clientAddress('172.18.0.1', '203.0.113.7')).toBe('172.18.0.1');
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
