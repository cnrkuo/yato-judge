import { isIP } from 'node:net';

/**
 * The peers whose `X-Forwarded-For` the HTTP adapter believes (its
 * `trustProxy`), as `@fastify/proxy-addr` presets: loopback (127.0.0.0/8, ::1), link-local
 * (169.254.0.0/16, fe80::/10) and private networks (10.0.0.0/8,
 * 172.16.0.0/12, 192.168.0.0/16, fc00::/7). The web server runs on such an
 * address and forwards the address of its own client; from anyone else the
 * header could say anything, so their own address is taken instead. The same
 * set as `trusted()` in apps/web/app/server.ts.
 */
export const TRUSTED_PROXIES = ['loopback', 'linklocal', 'uniquelocal'];

/**
 * The address of the client behind a request: `request.ip` (see
 * `TRUSTED_PROXIES`), unless a trusted peer forwarded something that is not
 * an IP address, which the adapter takes as it is; then the peer's own.
 */
export function clientAddressOf(request: { ip?: string; socket: { remoteAddress?: string } }): string {
  return request.ip && isIP(request.ip) ? request.ip : (request.socket.remoteAddress ?? '');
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
