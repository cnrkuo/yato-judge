/**
 * IP addresses and networks, for contests taken only from a computer lab.
 * Shared by the API (who may use an account, which seat a request comes
 * from) and the web app (reading the contest form).
 */

export interface Address {
  version: 4 | 6;
  value: bigint;
}

export interface Network extends Address {
  /** The network's first address, as a number. */
  base: bigint;
  /** Leading bits that every address of the network shares. */
  prefix: number;
  /** Normalised form: base address and prefix, `10.1.5.0/24`, `fd00::/64`. */
  cidr: string;
}

const BITS = { 4: 32, 6: 128 } as const;
const OCTET = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const GROUP = /^[\da-f]{1,4}$/i;

function ipv4(text: string): bigint | null {
  const parts = text.split('.');
  if (parts.length !== 4 || !parts.every((part) => OCTET.test(part))) return null;
  return parts.reduce((value, part) => (value << 8n) | BigInt(part), 0n);
}

function ipv6(text: string): bigint | null {
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const groupsOf = (half: string): number[] | null => {
    if (half === '') return [];
    const groups: number[] = [];
    const parts = half.split(':');
    for (const [index, part] of parts.entries()) {
      // The last part may be an IPv4 address (`::ffff:10.1.5.37`).
      if (index === parts.length - 1 && part.includes('.')) {
        const value = ipv4(part);
        if (value === null) return null;
        groups.push(Number(value >> 16n), Number(value & 0xffffn));
      } else if (GROUP.test(part)) {
        groups.push(Number.parseInt(part, 16));
      } else {
        return null;
      }
    }
    return groups;
  };
  const head = groupsOf(halves[0] ?? '');
  const tail = halves.length === 2 ? groupsOf(halves[1] ?? '') : [];
  if (!head || !tail) return null;
  const missing = 8 - head.length - tail.length;
  // `::` stands for at least one group; without it there must be all eight.
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...new Array<number>(halves.length === 2 ? missing : 0).fill(0), ...tail];
  return groups.reduce((value, group) => (value << 16n) | BigInt(group), 0n);
}

/** An address as written, without folding IPv4-mapped IPv6 into IPv4. */
function literal(text: string): Address | null {
  const v4 = ipv4(text);
  if (v4 !== null) return { version: 4, value: v4 };
  const v6 = text.includes(':') ? ipv6(text) : null;
  return v6 === null ? null : { version: 6, value: v6 };
}

const MAPPED = 0xffffn << 32n;

/**
 * An IPv4 or IPv6 address. An IPv4-mapped IPv6 address (`::ffff:10.1.5.37`,
 * as Node reports IPv4 clients on a dual-stack socket) is its IPv4 address.
 */
export function parseAddress(text: string): Address | null {
  const address = literal(text.trim());
  if (address?.version === 6 && address.value >> 32n === MAPPED >> 32n) {
    return { version: 4, value: address.value & 0xffffffffn };
  }
  return address;
}

function format({ version, value }: Address): string {
  if (version === 4) return [24n, 16n, 8n, 0n].map((shift) => (value >> shift) & 0xffn).join('.');
  const groups = Array.from({ length: 8 }, (_, index) => Number((value >> BigInt(112 - 16 * index)) & 0xffffn));
  // RFC 5952: the longest run of two or more zero groups becomes `::`.
  let best = { start: -1, length: 1 };
  for (let start = 0; start < 8; start++) {
    let length = 0;
    while (groups[start + length] === 0) length++;
    if (length > best.length) best = { start, length };
  }
  const hex = (part: number[]) => part.map((group) => group.toString(16)).join(':');
  if (best.start < 0) return hex(groups);
  return `${hex(groups.slice(0, best.start))}::${hex(groups.slice(best.start + best.length))}`;
}

const maskOf = (version: 4 | 6, prefix: number) => {
  const bits = BigInt(BITS[version]);
  return ((1n << bits) - 1n) ^ ((1n << (bits - BigInt(prefix))) - 1n);
};

/**
 * `10.1.5.0/24`, `fd00::/64`, or a bare address, which is a network of one.
 * Host bits are cleared (`10.1.5.7/24` is `10.1.5.0/24`). `null` for
 * anything else.
 */
export function parseNetwork(text: string): Network | null {
  const [written = '', prefixText, ...rest] = text.trim().split('/');
  if (rest.length > 0) return null;
  const address = literal(written);
  if (!address) return null;
  const bits = BITS[address.version];
  if (prefixText !== undefined && !/^\d{1,3}$/.test(prefixText)) return null;
  const prefix = prefixText === undefined ? bits : Number(prefixText);
  if (prefix > bits) return null;
  const base = address.value & maskOf(address.version, prefix);
  return {
    version: address.version,
    value: base,
    base,
    prefix,
    cidr: `${format({ ...address, value: base })}/${prefix}`,
  };
}

/** Whether the address is one of the network's. Garbage is in no network. */
export function networkContains(network: Network, address: string): boolean {
  const parsed = parseAddress(address);
  return (
    parsed !== null &&
    parsed.version === network.version &&
    (parsed.value & maskOf(network.version, network.prefix)) === network.base
  );
}

/**
 * The address's position in the network, its host number: `10.1.5.37` in
 * `10.1.5.0/24` is 37. Only the low 32 bits count (large IPv6 networks).
 * `null` when the address is not in the network.
 */
export function hostOffset(network: Network, address: string): number | null {
  if (!networkContains(network, address)) return null;
  const parsed = parseAddress(address) as Address;
  return Number((parsed.value - network.base) & 0xffffffffn);
}

/**
 * The one way an address is written: an IPv4-mapped IPv6 address as IPv4,
 * IPv6 in its shortest lowercase form. `null` for what is not an address.
 */
export function canonicalAddress(text: string): string | null {
  const address = parseAddress(text);
  return address && format(address);
}

/** How many addresses the network holds. */
export const networkSize = (network: Network): bigint => 1n << BigInt(BITS[network.version] - network.prefix);

/**
 * A student's host number, from the addresses their account may be used
 * from: the last part of the first one (`192.168.222.27` is 27; the last
 * group for IPv6; a network's base address for a network). `null` without
 * a usable entry.
 */
export function hostNumber(networks: readonly string[]): number | null {
  const first = networks[0] === undefined ? null : parseNetwork(networks[0]);
  if (!first) return null;
  return Number(first.base & (first.version === 4 ? 0xffn : 0xffffn));
}
