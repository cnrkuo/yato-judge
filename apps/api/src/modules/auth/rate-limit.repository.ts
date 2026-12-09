import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, inArray, lte, type SQL, sql } from 'drizzle-orm';
import { limitConcurrency } from '../../common/concurrency.js';
import { type Database, DB } from '../../database/database.module.js';
import { rateLimits } from '../../database/schema.js';

/** At most `limit` counts per key in each fixed window of `windowMs` milliseconds, from the key's first count. */
export interface RateRule {
  limit: number;
  windowMs: number;
}

/** One count an attempt adds to. `subject` names the account it is about, so it can be cleared with it. */
export interface RateCount {
  key: string;
  rule: RateRule;
  subject?: string;
}

/** A count that was already at its limit: the attempt was refused, and counted on it. */
export interface Refusal {
  key: string;
  /** Milliseconds until the count's window ends. */
  waitMs: number;
  /** The count, the refused attempt included. */
  count: number;
}

/** What an attempt counted: its refusals, none when admitted, and the window it was counted in, by key. */
export interface Admitted {
  refused: Refusal[];
  /** When each window the attempt was counted in started: the window's identity, for taking the count back. */
  windows: ReadonlyMap<string, number>;
}

/**
 * Where rate-limit counts are kept. A key's window starts at its first count
 * and ends `rule.windowMs` later; the first count after that starts a new one.
 * Times are the API's clock, in milliseconds.
 */
export interface RateLimitStore {
  /**
   * Counts an attempt, all or nothing: when none of `counts` is at its limit,
   * adds one to each and returns none. Otherwise the attempt is refused: adds
   * one only to those at their limit and returns them. A count already past
   * its limit, refused before in this window, is not added to again.
   */
  admit(counts: readonly RateCount[], now: number): Promise<Admitted>;
  /**
   * Takes back one count of `key` from the window that started at `window`
   * (`Admitted.windows`), while it lasts: never one of another window, as
   * after the key was cleared. Does nothing when there is none.
   */
  forgive(key: string, window: number, now: number): Promise<void>;
  /** The time, in milliseconds, by the one clock every API instance shares. */
  now(): Promise<number>;
  /** Forgets every count of `key`. */
  clear(key: string): Promise<void>;
  /** Forgets the counts about any of `subjects`; returns how many keys were forgotten. */
  clearSubjects(subjects: readonly string[]): Promise<number>;
  /** Forgets every count; returns how many keys were forgotten. */
  clearAll(): Promise<number>;
  /** Deletes the counts whose window ended at or before `now`; returns how many. */
  deleteExpired(now: number): Promise<number>;
}

/**
 * Admissions in one API process at once: at most half of the default pool of
 * ten connections, so logins waiting on one another never hold every
 * connection that other requests need.
 */
const ADMISSIONS_AT_ONCE = 5;

/** The lock admissions share and clearing takes alone (the two-key advisory lock space). */
const CLEARING = sql`hashtext('rate_limits'), 0`;

/** The lock of one key, in the one-key advisory lock space. */
const keyLock = (key: string) => sql`hashtextextended(${key}, 0)`;

/** A count with no stored row read for it. */
const unread = (count: RateCount) => ({ ...count, row: undefined });

/** The counts of `counts` at their limit in their current window, by the stored rows. */
function atLimit(
  counts: readonly RateCount[],
  rows: readonly { key: string; count: number; resetAt: Date }[],
  now: number,
) {
  return counts.flatMap((count) => {
    const row = rows.find((r) => r.key === count.key && now < r.resetAt.getTime());
    return row && row.count >= count.rule.limit ? [{ ...count, row }] : [];
  });
}

/**
 * The rate-limit counts, in `rate_limits`, shared by every API instance.
 *
 * `admit` decides and counts in one transaction holding the advisory lock of
 * each of its keys, taken in key order so two admissions never wait on each
 * other in a circle. Parallel attempts on a key cannot all pass its limit,
 * across all instances, while attempts on other keys go on. Clearing and
 * sweeping take the clearing lock alone, so neither falls between an
 * admission's read and its write. An attempt already refused before in its window is refused again
 * by one read, without a transaction or a write, so a flood of refused
 * attempts holds no lock.
 */
@Injectable()
export class RateLimitRepository implements RateLimitStore {
  private readonly admissions = limitConcurrency(ADMISSIONS_AT_ONCE);

  constructor(@Inject(DB) private readonly db: Database) {}

  async admit(counts: readonly RateCount[], now: number): Promise<Admitted> {
    if (counts.length === 0) return { refused: [], windows: new Map() };
    const keys = [...new Set(counts.map(({ key }) => key))].sort();
    const read = (db: Pick<Database, 'select'>) =>
      db
        .select({ key: rateLimits.key, count: rateLimits.count, resetAt: rateLimits.resetAt })
        .from(rateLimits)
        .where(inArray(rateLimits.key, keys));

    const refusedBefore = atLimit(counts, await read(this.db), now);
    if (refusedBefore.length > 0 && refusedBefore.every(({ rule, row }) => row.count > rule.limit)) {
      const refused = refusedBefore.map(({ key, row }) => ({
        key,
        waitMs: row.resetAt.getTime() - now,
        count: row.count + 1,
      }));
      return { refused, windows: new Map() };
    }

    const at = new Date(now);
    return this.admissions(() =>
      this.db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock_shared(${CLEARING})`);
        for (const key of keys) await tx.execute(sql`select pg_advisory_xact_lock(${keyLock(key)})`);
        const reached = atLimit(counts, await read(tx), now);

        const counted: Refusal[] = [];
        const windows = new Map<string, number>();
        for (const { key, rule, subject, row: prior } of reached.length > 0 ? reached : counts.map(unread)) {
          // Refused before in this window, by an attempt that took the lock first: nothing more to add.
          if (prior && prior.count > rule.limit) {
            counted.push({ key, waitMs: prior.resetAt.getTime() - now, count: prior.count + 1 });
            continue;
          }
          const [row] = await tx
            .insert(rateLimits)
            .values({ key, subject: subject ?? null, count: 1, startedAt: at, resetAt: new Date(now + rule.windowMs) })
            .onConflictDoUpdate({
              target: rateLimits.key,
              set: {
                count: sql`case when ${rateLimits.resetAt} > ${at} then ${rateLimits.count} + 1 else 1 end`,
                startedAt: sql`case when ${rateLimits.resetAt} > ${at} then ${rateLimits.startedAt} else excluded.started_at end`,
                resetAt: sql`case when ${rateLimits.resetAt} > ${at} then ${rateLimits.resetAt} else excluded.reset_at end`,
              },
            })
            .returning({ count: rateLimits.count, startedAt: rateLimits.startedAt, resetAt: rateLimits.resetAt });
          if (!row) continue;
          counted.push({ key, waitMs: row.resetAt.getTime() - now, count: row.count });
          windows.set(key, row.startedAt.getTime());
        }
        return { refused: reached.length > 0 ? counted : [], windows };
      }),
    );
  }

  async forgive(key: string, window: number, now: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${keyLock(key)})`);
      await tx
        .update(rateLimits)
        .set({ count: sql`${rateLimits.count} - 1` })
        .where(
          and(
            eq(rateLimits.key, key),
            gt(rateLimits.count, 0),
            gt(rateLimits.resetAt, new Date(now)),
            eq(rateLimits.startedAt, new Date(window)),
          ),
        );
    });
  }

  /** The database's clock: API hosts' clocks may disagree on when a shared window ends. */
  async now(): Promise<number> {
    const { rows } = await this.db.execute<{ ms: number }>(
      sql`select extract(epoch from clock_timestamp())::float8 * 1000 as ms`,
    );
    return Math.floor(Number(rows[0]?.ms));
  }

  async clear(key: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${keyLock(key)})`);
      await tx.delete(rateLimits).where(eq(rateLimits.key, key));
    });
  }

  async clearSubjects(subjects: readonly string[]): Promise<number> {
    if (subjects.length === 0) return 0;
    return this.clearing(inArray(rateLimits.subject, [...subjects]));
  }

  async clearAll(): Promise<number> {
    return this.clearing(sql`true`);
  }

  async deleteExpired(now: number): Promise<number> {
    // Under the clearing lock too: its row locks, taken in no particular order,
    // could otherwise meet those of an admission rolling its windows over.
    return this.clearing(lte(rateLimits.resetAt, new Date(now)));
  }

  /** Deletes the rows `where` matches while holding the clearing lock alone, so no admission is halfway. */
  private clearing(where: SQL): Promise<number> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${CLEARING})`);
      return deleteCounting(tx, where);
    });
  }
}

/**
 * Deletes the rows `where` matches and counts them in the database: made-up
 * names can leave many rows, and none of their keys need to reach the API.
 */
async function deleteCounting(db: Pick<Database, 'execute'>, where: SQL): Promise<number> {
  const { rows } = await db.execute<{ deleted: number }>(
    sql`with gone as (delete from ${rateLimits} where ${where} returning 1) select count(*)::int as deleted from gone`,
  );
  return rows[0]?.deleted ?? 0;
}
