import { AsyncLocalStorage } from 'node:async_hooks';
import { isIP } from 'node:net';
import { type Network, networkContains, parseNetwork } from '@yato/contract';

let configured: { text: string; networks: Network[] } | undefined;
/** `TRUSTED_PROXIES`: comma- or space-separated addresses or networks; empty when unset. */
function trustedProxies(): Network[] {
  const text = process.env.TRUSTED_PROXIES?.trim() ?? '';
  if (configured?.text !== text) {
    configured = {
      text,
      networks: text.split(/[\s,]+/).flatMap((entry) => (entry ? (parseNetwork(entry) ?? []) : [])),
    };
  }
  return configured.networks;
}

/**
 * Whether `address` is a proxy of ours, whose forwarding headers we believe:
 * one of `TRUSTED_PROXIES` when that is set, else any loopback, private or
 * link-local address. Set it for lab exams: machines in a private lab
 * network are otherwise taken for proxies, and could claim another
 * machine's address.
 */
export function trusted(address: string | undefined): boolean {
  const proxies = trustedProxies();
  if (proxies.length > 0) return !!address && proxies.some((network) => networkContains(network, address));
  const ip = (address ?? '').replace(/^::ffff:/, '');
  if (isIP(ip) === 6) return ip === '::1' || /^f[cd]/i.test(ip) || /^fe80:/i.test(ip);

  return /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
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
