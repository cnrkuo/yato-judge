import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { config } from '../config.js';

/** The header the web server sends `PROXY_SECRET` in, next to `X-Forwarded-For`. */
export const PROXY_SECRET_HEADER = 'x-proxy-secret';

type Request = { headers: Record<string, string | string[] | undefined>; socket: { remoteAddress?: string } };

/**
 * The address of the client behind a request. The web server forwards its
 * visitor's address in `X-Forwarded-For`, which is believed only from the
 * web server: with `PROXY_SECRET` set, from requests that carry it (the web
 * server's container has some private address, and so do lab machines that
 * can reach a published API port); without it, from loopback only (the web
 * server on this host). Everyone else, judges included, is taken at their
 * own address, as is a peer that forwards something that is not an address.
 */
export function clientAddressOf(request: Request, secret: string = config.proxySecret): string {
  const peer = request.socket.remoteAddress ?? '';
  const believed = secret ? sameSecret(request.headers[PROXY_SECRET_HEADER], secret) : isLoopback(peer);
  if (!believed) return peer;
  // The right-most entry is the one the web server wrote.
  const forwarded = header(request.headers['x-forwarded-for'])?.split(',').at(-1)?.trim() ?? '';
  return isIP(forwarded) ? forwarded : peer;
}

function header(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function sameSecret(sent: string | string[] | undefined, secret: string): boolean {
  const given = header(sent);
  if (given === undefined) return false;
  // Digests have one length, which timingSafeEqual needs; the secret's own is not given away.
  const digest = (text: string) => createHash('sha256').update(text).digest();
  return timingSafeEqual(digest(given), digest(secret));
}

function isLoopback(address: string): boolean {
  const ip = address.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
  return ip === '::1' || (isIP(ip) === 4 && ip.startsWith('127.'));
}

/**
 * The key a client's requests are counted under. An IPv4 address is its own
 * key, also when it comes IPv4-mapped (`::ffff:203.0.113.7`). An IPv6 address
 * is keyed by its /64 network (`2001:db8:1:2::/64`): a single host is often
 * given a whole /64, and could otherwise take a fresh address for every try.
 * Anything else is refused with a `TypeError`: every distinct string would
 * be a key of its own.
 */
export function addressKey(ip: string): string {
  const version = isIP(ip);
  if (version === 0) throw new TypeError(`Not an IP address: ${JSON.stringify(ip)}`);
  if (version === 4) return ip;
  const groups = groupsOf(ip);
  // An IPv4-mapped address (::ffff:0:0/96) carries the IPv4 one in its last two groups.
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:65535') {
    const bytes = groups.slice(6).flatMap((group) => [group >> 8, group & 0xff]);
    return bytes.join('.');
  }
  const network = groups.slice(0, 4).map((group) => group.toString(16));
  return `${network.join(':')}::/64`;
}

/** The eight 16-bit groups of a valid IPv6 address. */
function groupsOf(ip: string): number[] {
  // A zone (`fe80::1%eth0`) names a network interface, not part of the address.
  const address = ip.split('%', 1)[0] ?? '';
  const parse = (part: string): number[] =>
    part === ''
      ? []
      : part.split(':').flatMap((group) => {
          if (!group.includes('.')) return [Number.parseInt(group, 16)];
          // A dotted IPv4 tail (`::ffff:203.0.113.7`) fills the last two groups.
          const [a = 0, b = 0, c = 0, d = 0] = group.split('.').map(Number);
          return [(a << 8) | b, (c << 8) | d];
        });
  const [head = '', tail] = address.split('::');
  const left = parse(head);
  if (tail === undefined) return left;
  const right = parse(tail);
  return [...left, ...new Array<number>(8 - left.length - right.length).fill(0), ...right];
}
