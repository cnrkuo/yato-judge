import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { type Network, networkContains, parseNetwork } from '@yato/contract';

/** Where a reverse proxy on this host calls from; trusted when `TRUSTED_PROXIES` is unset. */
const LOOPBACK = '127.0.0.0/8 ::1';

/** The IPv4 default gateways of this machine, from Linux's route table; none where there is none to read. */
function defaultGateways(): string[] {
  let table: string;
  try {
    table = readFileSync('/proc/net/route', 'utf8');
  } catch {
    return [];
  }
  return table.split('\n').flatMap((line) => {
    const [, destination, gateway = ''] = line.split(/\s+/);
    if (destination !== '00000000' || gateway === '00000000') return [];
    // Written as hexadecimal in the machine's byte order: little-endian on x86-64.
    const bytes = gateway.match(/../g) ?? [];
    return [
      bytes
        .reverse()
        .map((byte) => Number.parseInt(byte, 16))
        .join('.'),
    ];
  });
}

let configured: { text: string; networks: Network[] } | undefined;
/**
 * `TRUSTED_PROXIES`: comma- or space-separated addresses or networks, or
 * `gateway` for this machine's default gateway; loopback when unset.
 */
function trustedProxies(): Network[] {
  const text = process.env.TRUSTED_PROXIES?.trim() || LOOPBACK;
  if (configured?.text !== text) {
    const entries = text.split(/[\s,]+/).flatMap((entry) => (entry === 'gateway' ? defaultGateways() : entry));
    configured = { text, networks: entries.flatMap((entry) => parseNetwork(entry) ?? []) };
  }
  return configured.networks;
}

/**
 * Whether `address` is a proxy of ours, whose forwarding headers we believe:
 * one of `TRUSTED_PROXIES`, or loopback when that is unset. A private
 * address alone proves nothing: lab machines have one too, and believing
 * them would let one claim another's address.
 */
export function trusted(address: string | undefined): boolean {
  return !!address && trustedProxies().some((network) => networkContains(network, address));
}

/**
 * The address of the visitor behind a request from `peer`. A trusted peer
 * (a reverse proxy) reports it in `X-Forwarded-For`, where every proxy
 * appends the address it was called from: the right-most entry not of our
 * own is the visitor, and anything to its left is theirs to make up. When
 * every entry is trusted: the left-most; an entry that is not an IP ends the
 * walk at the last good address.
 */
export function clientAddress(peer: string | undefined, forwardedFor: string | undefined): string | undefined {
  let address = peer?.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
  if (!trusted(address) || !forwardedFor) return address;

  for (const entry of forwardedFor.split(',').reverse()) {
    const hop = entry.trim();
    if (!isIP(hop)) break;
    address = hop;
    if (!trusted(hop)) break;
  }
  return address;
}

const current = new AsyncLocalStorage<string | undefined>();

/** Runs `run` with `address` as the visitor's address for everything it does, including awaits. */
export function withClientAddress<T>(address: string | undefined, run: () => T): T {
  return current.run(address, run);
}

/** The address of the visitor whose request is being handled; `undefined` outside a request. */
export function currentClientAddress(): string | undefined {
  return current.getStore();
}
