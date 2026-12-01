import { hostOffset, type Network, networkSize, parseNetwork, type SeatMapSchema } from '@yato/contract';

/**
 * The seat map of a lab exam, laid out from what `contest.seats` returns:
 * one grid per lab network, one tile per machine in host order, each with
 * the accounts last seen there, and the flags a teacher should look at.
 * A participant's seat is the machine they started on (their host number).
 */

export type SeatMapData = typeof SeatMapSchema.infer;
type UserRef = SeatMapData['participants'][number]['user'];

/** Tiles per row: `.1`–`.10`, `.11`–`.20`, … so `.27` is row 3, column 7. */
export const TILES_PER_ROW = 10;
/** An account not seen for longer is dimmed: it left, or the machine is off. */
const DIM_AFTER_MS = 2 * 60_000;
/** Sightings this close together count as at the same time. */
const TOGETHER_MS = 2 * 60_000;
/** Larger networks show only the machines with someone on them. */
const FULL_GRID_MAX = 256;

export interface SeatAccount {
  user: UserRef;
  nickname: string | null;
  dimmed: boolean;
  /** The seat (host number) a participant started on, when this is not it. */
  movedFrom: number | null;
  registered: boolean;
}
export interface Tile {
  host: number;
  accounts: SeatAccount[];
  /** Participants who started here and are now elsewhere. */
  left: { user: UserRef; to: string }[];
  /** Two or more accounts on this machine at once. */
  shared: boolean;
}
export interface Grid {
  network: string;
  tiles: Tile[];
}
export type Flag =
  | { kind: 'moved'; user: UserRef; from: number; to: string }
  | { kind: 'shared'; address: string; users: UserRef[] }
  | { kind: 'two-machines'; user: UserRef; addresses: string[] }
  | { kind: 'unregistered'; user: UserRef; address: string };

interface Account {
  user: UserRef;
  nickname: string | null;
  host: number | null;
  registered: boolean;
  /** Latest first. */
  sightings: { address: string; first: number; last: number }[];
}

const where = (networks: readonly Network[], address: string) => {
  for (const network of networks) {
    const host = hostOffset(network, address);
    if (host !== null) return { network, host };
  }
  return null;
};

export function seatMap(data: SeatMapData, now = Date.parse(data.now)) {
  const networks = data.labNetworks.flatMap((text) => parseNetwork(text) ?? []);
  const accounts: Account[] = [
    ...data.participants.map((p) => ({ ...p, registered: true })),
    ...data.others.map((o) => ({ ...o, host: null, registered: false })),
  ].map((account) => ({
    user: account.user,
    nickname: account.nickname,
    host: account.host,
    registered: account.registered,
    sightings: account.sightings
      .map((s) => ({ address: s.address, first: Date.parse(s.firstSeenAt), last: Date.parse(s.lastSeenAt) }))
      .sort((a, b) => b.last - a.last),
  }));

  const tiles = new Map<Network, Map<number, Tile>>(networks.map((network) => [network, new Map()]));
  const tileAt = (network: Network, host: number): Tile => {
    const grid = tiles.get(network) as Map<number, Tile>;
    let tile = grid.get(host);
    if (!tile) {
      tile = { host, accounts: [], left: [], shared: false };
      grid.set(host, tile);
    }
    return tile;
  };
  const flags: Flag[] = [];

  for (const account of accounts) {
    const [latest] = account.sightings;
    if (!latest) continue;
    const place = where(networks, latest.address);
    if (!place) continue;
    const moved = account.registered && account.host !== null && account.host !== place.host;
    tileAt(place.network, place.host).accounts.push({
      user: account.user,
      nickname: account.nickname,
      dimmed: now - latest.last > DIM_AFTER_MS,
      movedFrom: moved ? account.host : null,
      registered: account.registered,
    });
    if (moved && account.host !== null) {
      // The seat is where they started: in the network of their first sighting.
      const first = account.sightings.reduce((a, b) => (b.first < a.first ? b : a));
      const seat = where(networks, first.address)?.network ?? place.network;
      tileAt(seat, account.host).left.push({ user: account.user, to: latest.address });
      flags.push({ kind: 'moved', user: account.user, from: account.host, to: latest.address });
    }
    // At once, not one after the other: the other machine was still in use after this one was first.
    const elsewhere = account.sightings.filter(
      (s) => s.address !== latest.address && s.last > latest.first && latest.last - s.last <= TOGETHER_MS,
    );
    if (elsewhere.length > 0) {
      flags.push({
        kind: 'two-machines',
        user: account.user,
        addresses: [latest.address, ...elsewhere.map((s) => s.address)],
      });
    }
    if (!account.registered) flags.push({ kind: 'unregistered', user: account.user, address: latest.address });
  }

  // Several accounts last seen on one machine within a short while of each other.
  for (const account of accounts) {
    const [latest] = account.sightings;
    if (!latest) continue;
    const together = accounts.filter((other) => {
      const [theirs] = other.sightings;
      return theirs?.address === latest.address && Math.abs(theirs.last - latest.last) <= TOGETHER_MS;
    });
    const place = where(networks, latest.address);
    if (together.length < 2 || !place || together[0] !== account) continue;
    tileAt(place.network, place.host).shared = true;
    flags.push({ kind: 'shared', address: latest.address, users: together.map((other) => other.user) });
  }

  const grids: Grid[] = networks.map((network) => {
    const size = Number(networkSize(network) > BigInt(FULL_GRID_MAX) ? 0n : networkSize(network));
    // A full grid skips the network and broadcast addresses where there are such.
    const hosts =
      size >= 4 ? Array.from({ length: size - 2 }, (_, i) => i + 1) : Array.from({ length: size }, (_, i) => i);
    for (const host of hosts) tileAt(network, host);
    const grid = tiles.get(network) as Map<number, Tile>;
    return { network: network.cidr, tiles: [...grid.values()].sort((a, b) => a.host - b.host) };
  });

  return {
    grids,
    flags,
    unseen: data.participants.filter((p) => p.sightings.length === 0).map((p) => p.user),
    seen: data.participants.filter((p) => p.sightings.length > 0).length,
    total: data.participants.length,
  };
}
