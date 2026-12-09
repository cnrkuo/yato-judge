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
    for (let i = 0; i < times; i++) expect(await store.admit(counts, now)).toEqual([]);
  }

  it('admits until a count reaches its limit, then refuses with the wait left in its window', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')], 1_000);
    expect(await store.admit([count('a')], 21_000)).toEqual([{ key: 'a', waitMs: 40_000, count: 4 }]);
  });

  it('counts an admitted attempt on every count', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a'), count('b')]);
    expect(await store.admit([count('b')], 0)).toEqual([{ key: 'b', waitMs: 60_000, count: 4 }]);
  });

  it('counts a refused attempt only on the counts that refused it', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    expect(await store.admit([count('a'), count('b')], 0)).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
    await fill(store, 3, [count('b')]);
  });

  it('starts a new window once the old one ended, though its row was never deleted', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await fill(store, 3, [count('a')], 60_000);
    expect(await store.admit([count('a')], 60_000)).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
  });

  it('admits exactly one of two parallel attempts at one below the limit', async () => {
    const store = storeOf();
    await fill(store, 2, [count('a')]);
    const results = await Promise.all([store.admit([count('a')], 0), store.admit([count('a')], 0)]);
    expect(results.filter((refusals) => refusals.length === 0)).toHaveLength(1);
  });

  it('forgive takes back one count in the current window', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await store.forgive('a', 0, 10);
    await fill(store, 1, [count('a')], 10);
  });

  it('forgive never takes a count below zero', async () => {
    const store = storeOf();
    await fill(store, 1, [count('a')]);
    for (let i = 0; i < 3; i++) await store.forgive('a', 0, 0);
    await fill(store, 3, [count('a')]);
    expect(await store.admit([count('a')], 0)).toEqual([{ key: 'a', waitMs: 60_000, count: 4 }]);
  });

  it('forgive leaves alone a count whose window started after the attempt was counted', async () => {
    const store = storeOf();
    await fill(store, 1, [count('a')]);
    // An administrator clears the key, and a new attempt starts a new window at 10.
    await store.clear('a');
    await fill(store, 1, [count('a')], 10);
    await store.forgive('a', 0, 20);
    await fill(store, 2, [count('a')], 20);
    expect(await store.admit([count('a')], 20)).toEqual([{ key: 'a', waitMs: 59_990, count: 4 }]);
  });

  it('stores no count past the first refusal', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await store.admit([count('a')], 0);
    const later = [await store.admit([count('a')], 0), await store.admit([count('a')], 0)];
    expect(later).toEqual([[{ key: 'a', waitMs: 60_000, count: 5 }], [{ key: 'a', waitMs: 60_000, count: 5 }]]);
  });

  it('adds nothing to a count past its limit when another count of the attempt reaches its own', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await store.admit([count('a')], 0);
    await fill(store, 3, [count('b')]);
    expect(await store.admit([count('a'), count('b')], 0)).toEqual([
      { key: 'a', waitMs: 60_000, count: 5 },
      { key: 'b', waitMs: 60_000, count: 4 },
    ]);
    expect(await store.admit([count('a')], 0)).toEqual([{ key: 'a', waitMs: 60_000, count: 5 }]);
  });

  it('adds only the first of parallel refusals to a count at its limit', async () => {
    const store = storeOf();
    await fill(store, 3, [count('a')]);
    await Promise.all([store.admit([count('a')], 0), store.admit([count('a')], 0)]);
    expect(await store.admit([count('a')], 0)).toEqual([{ key: 'a', waitMs: 60_000, count: 5 }]);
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
    expect(await store.admit([count('a', 'x')], 0)).toEqual([]);
    expect(await store.admit([count('b', 'y'), count('c')], 0)).toEqual([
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

  it('deleteExpired deletes the counts whose window ended at or before now', async () => {
    const store = storeOf();
    await fill(store, 1, [count('a')]);
    expect(await store.deleteExpired(59_999)).toBe(0);
    expect(await store.deleteExpired(60_000)).toBe(1);
  });
});
