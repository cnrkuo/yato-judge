import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../testing/database.js';
import { MemoryRateLimitStore } from '../../testing/rate-limits.js';
import { type RateCount, RateLimitRepository, type RateLimitStore } from './rate-limit.repository.js';

const db = useTestDatabase();

const RULE = { limit: 3, windowMs: 60_000 };
const count = (key: string, subject?: string): RateCount => ({ key, rule: RULE, subject });

/** The time on the stores' clock, set by each test. */
let t = 0;

/** A clock for the repository that reads `time()` each time it is asked. */
const clockOf = (time: () => number) => () => sql`${time()}::float8`;

beforeEach(() => {
  t = 0;
});

// The in-memory store stands in for the repository in unit tests, so both
// must keep the same contract.
describe.each([
  [
    'RateLimitRepository',
    (): RateLimitStore =>
      new RateLimitRepository(
        db(),
        clockOf(() => t),
      ),
  ],
  ['MemoryRateLimitStore', (): RateLimitStore => new MemoryRateLimitStore(() => t)],
])('%s', (_, storeOf) => {
  /** Admits `times` attempts on `counts`, expecting each to pass. */
  async function fill(store: RateLimitStore, times: number, counts: RateCount[]) {
    for (let i = 0; i < times; i++) expect(await refusals(store, counts)).toEqual([]);
  }

  /** The refusals of an attempt on `counts`. */
  async function refusals(store: RateLimitStore, counts: RateCount[]) {
    return (await store.admit(counts)).refused;
  }

  /** The window an admitted attempt on `key` was counted in. */
  async function windowOf(store: RateLimitStore, key: string) {
    const window = (await store.admit([count(key)])).windows.get(key);
    if (window === undefined) throw new Error(`${key} was not counted`);
    return window;
  }

  it('admits until a count reaches its limit, then refuses with the wait left in its window', async () => {
    const store = storeOf();
    t = 1_000;
    await fill(store, 3, [count('a')]);
    t = 21_000;
    expect(await refusals(store, [count('a')])).toEqual([{ key: 'a', waitMs: 40_000, count: 4 }]);
  });

  it('counts an admitted attempt on every count', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a'), count('b')]);
    expect(await refusals(store, [count('b')])).toEqual([{ key: 'b', waitMs: 60_000, count: 4 }]);
  });

  it('counts a refused attempt only on the counts that refused it', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    expect(await refusals(store, [count('a'), count('b')])).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
    await fill(store, 3, [count('b')]);
  });

  it('starts a new window once the old one ended, though its row was never deleted', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    t = 60_000;
    await fill(store, 3, [count('a')]);
    expect(await refusals(store, [count('a')])).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
  });

  it('admits exactly one of two parallel attempts at one below the limit', async () => {
    const store = storeOf();
    await fill(store, 2, [count('a')]);
    const results = await Promise.all([store.admit([count('a')]), store.admit([count('a')])]);
    expect(results.filter(({ refused }) => refused.length === 0)).toHaveLength(1);
  });

  it('takeBack takes back one count of the window the attempt was counted in', async () => {
    const store = storeOf();
    await fill(store, 2, [count('a')]);
    await store.takeBack([{ key: 'a', window: await windowOf(store, 'a') }]);
    await fill(store, 1, [count('a')]);
    expect(await refusals(store, [count('a')])).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
  });

  it('takeBack never takes a count below zero', async () => {
    const store = storeOf();
    const window = await windowOf(store, 'a');
    for (let i = 0; i < 3; i++) await store.takeBack([{ key: 'a', window }]);
    await fill(store, 3, [count('a')]);
    expect(await refusals(store, [count('a')])).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
  });

  it('takeBack leaves alone a window opened after a clear, though at the same moment', async () => {
    const store = storeOf();
    const window = await windowOf(store, 'a');
    await store.clearAll();
    await fill(store, 1, [count('a')]);
    await store.takeBack([{ key: 'a', window }]);
    await fill(store, 2, [count('a')]);
    expect(await refusals(store, [count('a')])).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
  });

  it('stores no count past the first refusal', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await store.admit([count('a')]);
    const later = [await refusals(store, [count('a')]), await refusals(store, [count('a')])];
    expect(later).toEqual([[{ key: 'a', waitMs: 60_000, count: 5 }], [{ key: 'a', waitMs: 60_000, count: 5 }]]);
  });

  it('adds nothing to a count past its limit when another count of the attempt reaches its own', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await store.admit([count('a')]);
    await fill(store, 3, [count('b')]);
    expect(await refusals(store, [count('a'), count('b')])).toEqual([
      { key: 'a', waitMs: 60_000, count: 5 },
      { key: 'b', waitMs: 60_000, count: 4 },
    ]);
    expect(await refusals(store, [count('a')])).toEqual([{ key: 'a', waitMs: 60_000, count: 5 }]);
  });

  it('adds only the first of parallel refusals to a count at its limit', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await Promise.all([store.admit([count('a')]), store.admit([count('a')])]);
    expect(await refusals(store, [count('a')])).toEqual([{ key: 'a', waitMs: 60_000, count: 5 }]);
  });

  it('takeBack clearing a window forgets every count of that window', async () => {
    const store = storeOf();
    await fill(store, 2, [count('a')]);
    await store.takeBack([{ key: 'a', window: await windowOf(store, 'a'), clear: true }]);
    await fill(store, 3, [count('a')]);
  });

  it('takeBack clearing a window leaves alone a window opened after a clear, though at the same moment', async () => {
    const store = storeOf();
    const window = await windowOf(store, 'a');
    await store.clearAll();
    await fill(store, 3, [count('a')]);
    await store.takeBack([{ key: 'a', window, clear: true }]);
    expect(await refusals(store, [count('a')])).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
  });

  it('takeBack takes back every step it is given', async () => {
    const store = storeOf();
    await fill(store, 2, [count('a'), count('b')]);
    const { windows } = await store.admit([count('a'), count('b')]);
    await store.takeBack([
      { key: 'b', window: windows.get('b') ?? '', clear: true },
      { key: 'a', window: windows.get('a') ?? '' },
    ]);
    await fill(store, 1, [count('a')]);
    await fill(store, 3, [count('b')]);
    expect(await refusals(store, [count('a'), count('b')])).toEqual([
      { key: 'a', waitMs: 60_000, count: 4 },
      { key: 'b', waitMs: 60_000, count: 4 },
    ]);
  });

  it('clearSubjects forgets only the counts about those subjects', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a', 'x'), count('b', 'y'), count('c')]);
    expect(await store.clearSubjects(['x'])).toBe(1);
    expect(await refusals(store, [count('a', 'x')])).toEqual([]);
    expect(await refusals(store, [count('b', 'y'), count('c')])).toEqual([
      { key: 'b', waitMs: 60_000, count: 4 },
      { key: 'c', waitMs: 60_000, count: 4 },
    ]);
  });

  it('clearAll forgets every count', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a', 'x'), count('b')]);
    expect(await store.clearAll()).toBe(2);
    await fill(store, 3, [count('a', 'x'), count('b')]);
  });

  it('trimSubjects keeps only the counts under that prefix whose windows end last', async () => {
    const store = storeOf();
    for (const [i, key] of ['a', 'b', 'c'].entries()) {
      t = i * 10;
      await fill(store, 1, [count(key, `n:${key}`)]);
    }
    await fill(store, 1, [count('d', 'account')]);
    expect(await store.trimSubjects('n:', 2)).toBe(1);
    expect(await store.clearSubjects(['n:a'])).toBe(0);
    expect(await store.clearSubjects(['n:b', 'n:c', 'account'])).toBe(3);
  });

  it('deleteExpired deletes the counts whose window ended by now', async () => {
    const store = storeOf();
    await fill(store, 1, [count('a')]);
    t = 59_999;
    expect(await store.deleteExpired()).toBe(0);
    t = 60_000;
    expect(await store.deleteExpired()).toBe(1);
  });
});

describe('RateLimitRepository clock', () => {
  it('decides an attempt by the time once it holds the locks, not the time it waited from', async () => {
    const store = new RateLimitRepository(
      db(),
      clockOf(() => t),
    );
    for (let i = 0; i < 3; i++) await store.admit([count('a')]);
    // The window ends while the attempt waits for its turn.
    const times = [59_999];
    const waiting = new RateLimitRepository(
      db(),
      clockOf(() => times.shift() ?? 60_000),
    );
    expect((await waiting.admit([count('a')])).refused).toEqual([]);
  });

  it("tells the time by the database's clock unless given another", async () => {
    const store = new RateLimitRepository(db());
    for (let i = 0; i < 3; i++) await store.admit([count('a')]);
    const [refusal] = (await store.admit([count('a')])).refused;
    expect(refusal?.waitMs).toBeGreaterThan(55_000);
    expect(refusal?.waitMs).toBeLessThanOrEqual(60_000);
  });
});

describe('RateLimitRepository sweeping', () => {
  it('deletes every expired count, however many, in batches that each let admissions through', async () => {
    await db().execute(
      sql`insert into rate_limits select 'k' || g, null, 1, gen_random_uuid(), to_timestamp(0) from generate_series(1, 2500) g`,
    );
    await expect(
      new RateLimitRepository(
        db(),
        clockOf(() => 1_000),
      ).deleteExpired(),
    ).resolves.toBe(2500);
  });
});
