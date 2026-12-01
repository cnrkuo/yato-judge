import { TeamState } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { type SeatMapData, seatMap } from './seat-map';

const now = Date.parse('2026-06-01T09:30:00Z');
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const sighting = (address: string, lastMinutesAgo: number, firstMinutesAgo = lastMinutesAgo + 1) => ({
  address,
  firstSeenAt: ago(firstMinutesAgo),
  lastSeenAt: ago(lastMinutesAgo),
});
let nextId = 1;
const participant = (username: string, host: number | null, sightings: ReturnType<typeof sighting>[]) => ({
  user: { id: nextId++, username },
  nickname: null,
  state: TeamState.ACCEPTED,
  host,
  sightings,
});
const data = (overrides: Partial<SeatMapData> = {}): SeatMapData => ({
  labNetworks: ['192.168.222.0/24'],
  running: true,
  now: new Date(now).toISOString(),
  participants: [],
  others: [],
  ...overrides,
});
const tile = (map: ReturnType<typeof seatMap>, host: number) => map.grids[0]?.tiles.find((t) => t.host === host);

describe('seatMap', () => {
  it('lays out every host of a /24 in order, so .27 is the 27th tile', () => {
    const map = seatMap(data());
    expect(map.grids[0]?.network).toBe('192.168.222.0/24');
    expect(map.grids[0]?.tiles).toHaveLength(254);
    expect(map.grids[0]?.tiles[0]?.host).toBe(1);
    expect(map.grids[0]?.tiles[26]?.host).toBe(27);
  });

  it('puts each account on the machine it was last seen at', () => {
    const map = seatMap(data({ participants: [participant('alice', 1, [sighting('192.168.222.1', 0)])] }));
    expect(tile(map, 1)?.accounts.map((a) => [a.user.username, a.movedFrom, a.dimmed])).toEqual([
      ['alice', null, false],
    ]);
    expect(map.seen).toBe(1);
  });

  it('shows who moved: "moved from .27" where they are, and where they went at their seat', () => {
    const ken = participant('ken', 27, [sighting('192.168.222.27', 20, 50), sighting('192.168.222.31', 0, 19)]);
    const map = seatMap(data({ participants: [ken] }));
    expect(tile(map, 31)?.accounts[0]).toMatchObject({ user: { username: 'ken' }, movedFrom: 27 });
    expect(tile(map, 27)?.accounts).toEqual([]);
    expect(tile(map, 27)?.left).toEqual([{ user: ken.user, to: '192.168.222.31' }]);
    expect(map.flags).toContainEqual({ kind: 'moved', user: ken.user, from: 27, to: '192.168.222.31' });
  });

  it('flags two accounts on one machine within two minutes of each other', () => {
    const lily = participant('lily', 33, [sighting('192.168.222.33', 0)]);
    const mia = participant('mia', 33, [sighting('192.168.222.33', 1)]);
    const map = seatMap(data({ participants: [lily, mia] }));
    expect(tile(map, 33)?.shared).toBe(true);
    expect(map.flags).toContainEqual({ kind: 'shared', address: '192.168.222.33', users: [lily.user, mia.user] });
  });

  it('flags one account on two machines within two minutes', () => {
    const omar = participant('omar', 5, [sighting('192.168.222.5', 1, 10), sighting('192.168.222.6', 0, 2)]);
    const map = seatMap(data({ participants: [omar] }));
    expect(map.flags).toContainEqual({
      kind: 'two-machines',
      user: omar.user,
      addresses: ['192.168.222.6', '192.168.222.5'],
    });
    expect(tile(map, 5)?.accounts).toEqual([]);
  });

  it('does not flag a student who simply changed seats, one machine after the other', () => {
    // Left .27 a minute ago and sat down at .31 since.
    const ken = participant('ken', 27, [sighting('192.168.222.27', 1, 40), sighting('192.168.222.31', 0, 0.5)]);
    const map = seatMap(data({ participants: [ken] }));
    expect(map.flags.map((flag) => flag.kind)).toEqual(['moved']);
  });

  it('dims an account not seen for more than two minutes', () => {
    const map = seatMap(data({ participants: [participant('pat', 8, [sighting('192.168.222.8', 3)])] }));
    expect(tile(map, 8)?.accounts[0]?.dimmed).toBe(true);
  });

  it('flags accounts seen in the lab that are not in the exam', () => {
    const stranger = {
      user: { id: 99, username: 'guest42' },
      nickname: null,
      sightings: [sighting('192.168.222.45', 1)],
    };
    const map = seatMap(data({ others: [stranger] }));
    expect(tile(map, 45)?.accounts[0]).toMatchObject({ registered: false });
    expect(map.flags).toContainEqual({ kind: 'unregistered', user: stranger.user, address: '192.168.222.45' });
  });

  it('lists participants never seen in the lab', () => {
    const nora = participant('nora', null, []);
    expect(seatMap(data({ participants: [nora] })).unseen).toEqual([nora.user]);
  });

  it('shows only the machines with someone on them in a network larger than 256 addresses', () => {
    const wide = data({
      labNetworks: ['10.1.0.0/16'],
      participants: [participant('quinn', 300, [sighting('10.1.1.44', 0)])],
    });
    expect(seatMap(wide).grids[0]?.tiles.map((t) => t.host)).toEqual([300]);
  });
});
