import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../testing/database.js';
import { MemoryRateLimitStore } from '../../testing/rate-limits.js';
import { type RateCount, RateLimitRepository, type RateLimitStore } from './rate-limit.repository.js';

const db = useTestDatabase();

const RULE = { limit: 3, windowMs: 60_000 };
const count = (key: string, subject?: string): RateCount => ({ key, rule: RULE, subject });

// The in-memory store stands in for the repository in unit tests, so both
// must keep the same contract.
describe.each([
  ['RateLimitRepository', (): RateLimitStore => new RateLimitRepository(db())],
  ['MemoryRateLimitStore', (): RateLimitStore => new MemoryRateLimitStore()],
])('%s', (_, storeOf) => {
  /** Admits `times` attempts on `counts` at `now`, expecting each to pass. */
  async function fill(store: RateLimitStore, times: number, counts: RateCount[], now = 0) {
    for (let i = 0; i < times; i++) expect(await refusals(store, counts, now)).toEqual([]);
  }

  /** The refusals of an attempt on `counts` at `now`. */
  async function refusals(store: RateLimitStore, counts: RateCount[], now: number) {
    return (await store.admit(counts, now)).refused;
  }

  /** The window an admitted attempt on `key` at `now` was counted in. */
  async function windowOf(store: RateLimitStore, key: string, now: number) {
    return (await store.admit([count(key)], now)).windows.get(key);
  }

  it('admits until a count reaches its limit, then refuses with the wait left in its window', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')], 1_000);
    expect(await refusals(store, [count('a')], 21_000)).toEqual([{ key: 'a', waitMs: 40_000, count: 4 }]);
  });

  it('counts an admitted attempt on every count', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a'), count('b')]);
    expect(await refusals(store, [count('b')], 0)).toEqual([{ key: 'b', waitMs: 60_000, count: 4 }]);
  });

  it('counts a refused attempt only on the counts that refused it', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    expect(await refusals(store, [count('a'), count('b')], 0)).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
    await fill(store, 3, [count('b')]);
  });

  it('starts a new window once the old one ended, though its row was never deleted', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await fill(store, 3, [count('a')], 60_000);
    expect(await refusals(store, [count('a')], 60_000)).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
  });

  it('admits exactly one of two parallel attempts at one below the limit', async () => {
    const store = storeOf();
    await fill(store, 2, [count('a')]);
    const results = await Promise.all([store.admit([count('a')], 0), store.admit([count('a')], 0)]);
    expect(results.filter(({ refused }) => refused.length === 0)).toHaveLength(1);
  });

  it('reports the window an attempt was counted in, whoever opened it', async () => {
    const store = storeOf();
    await fill(store, 1, [count('a')], 10);
    // An attempt that read its clock at 5 but was counted after the one at 10 opened the window.
    expect(await windowOf(store, 'a', 5)).toBe(10);
  });

  it('forgive takes back one count of the window the attempt was counted in', async () => {
    const store = storeOf();
    await fill(store, 2, [count('a')], 10);
    const window = await windowOf(store, 'a', 5);
    await store.forgive('a', window ?? Number.NaN, 20);
    await fill(store, 1, [count('a')], 20);
    expect(await refusals(store, [count('a')], 20)).toEqual([{ key: 'a', waitMs: 59_990, count: 4 }]);
  });

  it('forgive never takes a count below zero', async () => {
    const store = storeOf();
    const window = await windowOf(store, 'a', 0);
    for (let i = 0; i < 3; i++) await store.forgive('a', window ?? Number.NaN, 0);
    await fill(store, 3, [count('a')]);
    expect(await refusals(store, [count('a')], 0)).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
  });

  it('forgive leaves alone the counts of a later window', async () => {
    const store = storeOf();
    const window = await windowOf(store, 'a', 0);
    // An administrator clears the key, and a new attempt starts a new window at 10.
    await store.clear('a');
    await fill(store, 1, [count('a')], 10);
    await store.forgive('a', window ?? Number.NaN, 20);
    await fill(store, 2, [count('a')], 20);
    expect(await refusals(store, [count('a')], 20)).toEqual([{ key: 'a', waitMs: 59_990, count: 4 }]);
  });

  it('stores no count past the first refusal', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await store.admit([count('a')], 0);
    const later = [await refusals(store, [count('a')], 0), await refusals(store, [count('a')], 0)];
    expect(later).toEqual([[{ key: 'a', waitMs: 60_000, count: 5 }], [{ key: 'a', waitMs: 60_000, count: 5 }]]);
  });

  it('adds nothing to a count past its limit when another count of the attempt reaches its own', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await store.admit([count('a')], 0);
    await fill(store, 3, [count('b')]);
    expect(await refusals(store, [count('a'), count('b')], 0)).toEqual([
      { key: 'a', waitMs: 60_000, count: 5 },
      { key: 'b', waitMs: 60_000, count: 4 },
    ]);
    expect(await refusals(store, [count('a')], 0)).toEqual([{ key: 'a', waitMs: 60_000, count: 5 }]);
  });

  it('adds only the first of parallel refusals to a count at its limit', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await Promise.all([store.admit([count('a')], 0), store.admit([count('a')], 0)]);
    expect(await refusals(store, [count('a')], 0)).toEqual([{ key: 'a', waitMs: 60_000, count: 5 }]);
  });

  it('clear forgets every count of the key', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await store.clear('a');
    await fill(store, 3, [count('a')]);
  });

  it('clearSubjects forgets only the counts about those subjects', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a', 'x'), count('b', 'y'), count('c')]);
    expect(await store.clearSubjects(['x'])).toBe(1);
    expect(await refusals(store, [count('a', 'x')], 0)).toEqual([]);
    expect(await refusals(store, [count('b', 'y'), count('c')], 0)).toEqual([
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

  it('tells the time by one clock for every API instance', async () => {
    const before = Date.now();
    const now = await storeOf().now();
    expect(Math.abs(now - before)).toBeLessThan(5_000);
  });

  it('deleteExpired deletes the counts whose window ended at or before now', async () => {
    const store = storeOf();
    await fill(store, 1, [count('a')]);
    expect(await store.deleteExpired(59_999)).toBe(0);
    expect(await store.deleteExpired(60_000)).toBe(1);
  });
});
