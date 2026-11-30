import { AsyncLocalStorage } from 'node:async_hooks';
import { isIP } from 'node:net';

/** Whether `address` is loopback, private or link-local: a proxy of ours, whose forwarding headers we believe. */
export function trusted(address: string | undefined): boolean {
  const ip = (address ?? '').replace(/^::ffff:/, '');
  if (isIP(ip) === 6) return ip === '::1' || /^f[cd]/i.test(ip) || /^fe80:/i.test(ip);

  return /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}

/**
 * The address of the visitor behind a request from `peer`. A trusted peer
 * (a reverse proxy) reports it in `X-Forwarded-For`, where every proxy
 * appends the address it was called from: the right-most entry not of our
 * own is the visitor, and anything to its left is theirs to make up. All
 * entries trusted → the left-most; an entry that is not an IP ends the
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

/** Runs `run` with `address` as the visitor's address for everything it does, awaits included. */
export function withClientAddress<T>(address: string | undefined, run: () => T): T {
  return current.run(address, run);
}

/** The address of the visitor whose request is being handled; `undefined` outside a request. */
export function currentClientAddress(): string | undefined {
  return current.getStore();
}
