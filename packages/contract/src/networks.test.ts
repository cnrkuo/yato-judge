import { describe, expect, it } from 'vitest';
import {
  canonicalAddress,
  hostNumber,
  hostOffset,
  type Network,
  networkContains,
  parseAddress,
  parseNetwork,
} from './networks.js';

/** A network the test knows to be valid. */
function net(text: string): Network {
  const network = parseNetwork(text);
  if (!network) throw new Error(`not a network: ${text}`);
  return network;
}

const lab = net('10.1.5.0/24');
const seat = net('10.1.6.17');

describe('parseNetwork', () => {
  it('normalises an IPv4 network to its base address', () => {
    expect(parseNetwork('10.1.5.7/24')?.cidr).toBe('10.1.5.0/24');
  });

  it('reads a bare address as a single host', () => {
    expect(seat.cidr).toBe('10.1.6.17/32');
  });

  it('writes IPv6 networks in their shortest form', () => {
    expect(parseNetwork('fd00:0:0:0::/64')?.cidr).toBe('fd00::/64');
    expect(parseNetwork('2001:DB8:0:0:1:0:0:1')?.cidr).toBe('2001:db8::1:0:0:1/128');
  });

  it('tolerates surrounding spaces', () => {
    expect(parseNetwork('  192.168.222.0/24 ')?.cidr).toBe('192.168.222.0/24');
  });

  it('refuses what is not an address or network', () => {
    for (const text of [
      '',
      'nope',
      '1.2.3',
      '1.2.3.256',
      '10.1.5.0/33',
      '10.1.5.0/',
      '01.2.3.4',
      'fd00::/129',
      ':::1',
    ]) {
      expect(parseNetwork(text), text).toBeNull();
    }
  });
});

describe('parseAddress', () => {
  it('reads an IPv4-mapped IPv6 address as the IPv4 address', () => {
    expect(parseAddress('::ffff:10.1.5.37')).toEqual(parseAddress('10.1.5.37'));
  });
});

describe('networkContains', () => {
  it('holds the addresses of its range, mapped ones included', () => {
    expect(networkContains(lab, '10.1.5.37')).toBe(true);
    expect(networkContains(lab, '::ffff:10.1.5.37')).toBe(true);
    expect(networkContains(lab, '10.1.6.1')).toBe(false);
    expect(networkContains(seat, '10.1.6.17')).toBe(true);
  });

  it('never mixes IPv4 and IPv6, nor accepts garbage', () => {
    expect(networkContains(net('::/0'), '10.1.5.37')).toBe(false);
    expect(networkContains(lab, 'not an address')).toBe(false);
  });
});

describe('hostOffset', () => {
  it('is the position of the address within the network', () => {
    expect(hostOffset(lab, '10.1.5.37')).toBe(37);
    expect(hostOffset(lab, '::ffff:10.1.5.27')).toBe(27);
    expect(hostOffset(seat, '10.1.6.17')).toBe(0);
  });

  it('keeps the low 32 bits of an IPv6 offset', () => {
    expect(hostOffset(net('fd00::/64'), 'fd00::1:2')).toBe(0x10002);
    expect(hostOffset(net('fd00::/32'), 'fd00::1:0:0:5')).toBe(5);
  });

  it('is null outside the network', () => {
    expect(hostOffset(lab, '10.1.6.37')).toBeNull();
  });
});

describe('canonicalAddress', () => {
  it('writes an address one way only: mapped IPv6 as IPv4, IPv6 in its shortest form', () => {
    expect(canonicalAddress('::ffff:10.1.5.37')).toBe('10.1.5.37');
    expect(canonicalAddress('FD00:0:0:0:0:0:0:1')).toBe('fd00::1');
    expect(canonicalAddress('192.168.222.27')).toBe('192.168.222.27');
  });

  it('is null for what is not an address', () => {
    expect(canonicalAddress('lab 301')).toBeNull();
  });
});

describe('hostNumber', () => {
  it("is the last part of the first allowed address: a lab machine's seat", () => {
    expect(hostNumber(['192.168.222.27/32', '10.0.0.5/32'])).toBe(27);
    expect(hostNumber(['fd00::1:2/128'])).toBe(2);
  });

  it('is the base of a network, and nothing without an entry', () => {
    expect(hostNumber(['10.1.5.0/24'])).toBe(0);
    expect(hostNumber([])).toBeNull();
    expect(hostNumber(['garbage'])).toBeNull();
  });
});
