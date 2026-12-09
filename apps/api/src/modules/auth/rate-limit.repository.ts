import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, desc, eq, gt, inArray, lte, type SQL, sql } from 'drizzle-orm';
import { limitConcurrency, queueByKey } from '../../common/concurrency.js';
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

/** One count to take back from the window an attempt was counted in; with `clear`, every count of that window. */
export interface TakeBack {
  key: string;
  /** The window (`Admitted.windows`): another window of the key is left alone. */
  window: string;
  clear?: boolean;
}

/** What an attempt counted: its refusals, none when admitted, and the window it was counted in, by key. */
export interface Admitted {
  refused: Refusal[];
  /** The window each key was counted in, for taking the count back from that window only. */
  windows: ReadonlyMap<string, string>;
}

/**
 * Where rate-limit counts are kept. A key's window starts at its first count
 * and ends `rule.windowMs` later; the first count after that starts a new one.
 * Every window gets an identity of its own, which no later window of the key
 * shares. The store tells the time itself, by the one clock every API
 * instance shares, at the moment it decides.
 */
export interface RateLimitStore {
  /**
   * Counts an attempt, all or nothing: when none of `counts` is at its limit,
   * adds one to each and returns none. Otherwise the attempt is refused: adds
   * one only to those at their limit and returns them. A count already past
   * its limit, refused before in this window, is not added to again.
   */
  admit(counts: readonly RateCount[]): Promise<Admitted>;
  /**
   * Takes back what an attempt counted, all of `steps` at once: each touches
   * its key only while `window` is the key's current one, never another
   * window, as after the key was cleared. A count never goes below zero.
   */
  takeBack(steps: readonly TakeBack[]): Promise<void>;
  /** Forgets the counts about any of `subjects`; returns how many keys were forgotten. */
  clearSubjects(subjects: readonly string[]): Promise<number>;
  /** Forgets every count; returns how many keys were forgotten. */
  clearAll(): Promise<number>;
  /** Deletes the counts whose window has ended; returns how many. */
  deleteExpired(): Promise<number>;
  /**
   * Deletes the counts whose subject starts with `prefix`, beyond the `keep`
   * whose windows end last; returns how many. Other counts stay.
   */
  trimSubjects(prefix: string, keep: number): Promise<number>;
}

/**
 * The time, in milliseconds, as an SQL expression: read in the query that
 * decides by it, so no wait for a connection falls between the two.
 */
export type RateLimitClock = () => SQL;

/** Replaces the database's clock in tests; never provided in the app. */
export const RATE_LIMIT_CLOCK = Symbol('RATE_LIMIT_CLOCK');

/** The database's clock: API hosts' clocks may disagree on when a shared window ends. */
const databaseClock: RateLimitClock = () => sql`extract(epoch from clock_timestamp())::float8 * 1000`;

/**
 * Admissions and take-backs in one API process at once: at most half of the
 * default pool of ten connections, so logins waiting on one another never
 * hold every connection that other requests need.
 */
const TRANSACTIONS_AT_ONCE = 5;

/** Expired counts one sweep transaction deletes, so it never holds the clearing lock for long. */
const SWEEP_BATCH = 1000;

/** The lock admissions and take-backs share and clearing takes alone (the two-key advisory lock space). */
const CLEARING = sql`hashtext('rate_limits'), 0`;

/** The lock of one key, in the one-key advisory lock space. */
const keyLock = (key: string) => sql`hashtextextended(${key}, 0)`;

/** A transaction on the database. */
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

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
 * across all instances, while attempts on other keys go on. It tells the
 * time once it holds them, so a window that ended while it waited has ended.
 * Take-backs lock the same way. Clearing and sweeping take the clearing lock
 * alone, so neither falls between an admission's read and its write, nor
 * meets a take-back's row locks in another order. An attempt already refused
 * before in its window is refused again by one read, without a transaction or
 * a write, so a flood of refused attempts holds no lock.
 */
@Injectable()
export class RateLimitRepository implements RateLimitStore {
  private readonly transactions = limitConcurrency(TRANSACTIONS_AT_ONCE);
  /**
   * Work on keys another transaction of this process holds waits here, before
   * it takes a slot or a connection: a classroom behind one address, whose
   * logins share a key, cannot fill every slot while sign-ins elsewhere wait.
   */
  private readonly byKey = queueByKey();

  private readonly clock: RateLimitClock;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Optional() @Inject(RATE_LIMIT_CLOCK) clock?: RateLimitClock,
  ) {
    this.clock = clock ?? databaseClock;
  }

  async admit(counts: readonly RateCount[]): Promise<Admitted> {
    if (counts.length === 0) return { refused: [], windows: new Map() };
    const keys = [...new Set(counts.map(({ key }) => key))].sort();
    const read = (db: Pick<Database, 'select'>) =>
      db
        .select({ key: rateLimits.key, count: rateLimits.count, resetAt: rateLimits.resetAt })
        .from(rateLimits)
        .where(inArray(rateLimits.key, keys));

    // One query: the counts, and the time they were read at. No rows, no time needed: nothing is at its limit.
    // Under the five-at-once limit too, so a flood of refused attempts never holds more connections than that.
    const rowsBefore = await this.transactions(() =>
      this.db
        .select({
          key: rateLimits.key,
          count: rateLimits.count,
          resetAt: rateLimits.resetAt,
          now: sql<number>`${this.clock()}`.mapWith(Number),
        })
        .from(rateLimits)
        .where(inArray(rateLimits.key, keys)),
    );
    const before = Math.floor(rowsBefore[0]?.now ?? 0);
    const refusedBefore = atLimit(counts, rowsBefore, before);
    if (refusedBefore.length > 0 && refusedBefore.every(({ rule, row }) => row.count > rule.limit)) {
      const refused = refusedBefore.map(({ key, row }) => ({
        key,
        waitMs: row.resetAt.getTime() - before,
        count: row.count + 1,
      }));
      return { refused, windows: new Map() };
    }

    return this.locked(keys, async (tx) => {
      // The time it decides by: whatever it waited for to get here is over.
      const now = await this.time(tx);
      const at = new Date(now);
      const reached = atLimit(counts, await read(tx), now);

      const counted: Refusal[] = [];
      const windows = new Map<string, string>();
      for (const { key, rule, subject, row: prior } of reached.length > 0 ? reached : counts.map(unread)) {
        // Refused before in this window, by an attempt that took the lock first: nothing more to add.
        if (prior && prior.count > rule.limit) {
          counted.push({ key, waitMs: prior.resetAt.getTime() - now, count: prior.count + 1 });
          continue;
        }
        const [row] = await tx
          .insert(rateLimits)
          .values({
            key,
            subject: subject ?? null,
            count: 1,
            generation: sql`gen_random_uuid()`,
            resetAt: new Date(now + rule.windowMs),
          })
          .onConflictDoUpdate({
            target: rateLimits.key,
            set: {
              count: sql`case when ${rateLimits.resetAt} > ${at} then ${rateLimits.count} + 1 else 1 end`,
              generation: sql`case when ${rateLimits.resetAt} > ${at} then ${rateLimits.generation} else excluded.generation end`,
              resetAt: sql`case when ${rateLimits.resetAt} > ${at} then ${rateLimits.resetAt} else excluded.reset_at end`,
            },
          })
          .returning({ count: rateLimits.count, generation: rateLimits.generation, resetAt: rateLimits.resetAt });
        if (!row) continue;
        counted.push({ key, waitMs: row.resetAt.getTime() - now, count: row.count });
        windows.set(key, row.generation);
      }
      return { refused: reached.length > 0 ? counted : [], windows };
    });
  }

  async takeBack(steps: readonly TakeBack[]): Promise<void> {
    if (steps.length === 0) return;
    const keys = [...new Set(steps.map(({ key }) => key))].sort();
    // One transaction, so one connection, per attempt, locked as admissions are: it touches several rows,
    // whose row locks must never meet those of a clearing in another order.
    // A window that has ended can lose a count too: the next attempt starts over anyway.
    await this.locked(keys, async (tx) => {
      for (const { key, window, clear } of steps) {
        const ofWindow = and(eq(rateLimits.key, key), eq(rateLimits.generation, window));
        if (clear) await tx.delete(rateLimits).where(ofWindow);
        else {
          await tx
            .update(rateLimits)
            .set({ count: sql`${rateLimits.count} - 1` })
            .where(and(ofWindow, gt(rateLimits.count, 0)));
        }
      }
    });
  }

  /**
   * Runs `run` in a transaction holding the shared clearing lock and the lock
   * of each of `keys`, in key order. It first waits its turn in this process
   * behind work on the same keys, then for a slot, so only work ready to go
   * holds a connection.
   */
  private locked<T>(keys: readonly string[], run: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.byKey(keys, () =>
      this.transactions(() =>
        this.db.transaction(async (tx) => {
          await tx.execute(sql`select pg_advisory_xact_lock_shared(${CLEARING})`);
          for (const key of [...keys].sort()) await tx.execute(sql`select pg_advisory_xact_lock(${keyLock(key)})`);
          return run(tx);
        }),
      ),
    );
  }

  async clearSubjects(subjects: readonly string[]): Promise<number> {
    if (subjects.length === 0) return 0;
    return this.clearing(inArray(rateLimits.subject, [...subjects]));
  }

  async clearAll(): Promise<number> {
    return this.clearing(sql`true`);
  }

  async deleteExpired(): Promise<number> {
    // Under the clearing lock too: its row locks, taken in no particular order,
    // could otherwise meet those of an admission rolling its windows over.
    // In batches, each its own transaction, so admissions get the lock between
    // them however many counts a surge of made-up names left behind.
    // The clock in a subquery is read once, so the cutoff can bound a scan of rate_limits_reset_at_idx;
    // read for each row, as a volatile function is, it would make the sweep scan the whole table.
    const expired = lte(rateLimits.resetAt, sql`to_timestamp((select ${this.clock()}) / 1000)`);
    // = any(array(...)), not in (...): the planner then deletes by primary key instead of scanning to join.
    const batch = sql`${rateLimits.key} = any(array(select ${rateLimits.key} from ${rateLimits} where ${expired} limit ${SWEEP_BATCH}))`;
    let total = 0;
    for (;;) {
      const deleted = await this.clearing(batch);
      total += deleted;
      if (deleted < SWEEP_BATCH) return total;
    }
  }

  /** The time by the clock, in milliseconds. */
  private async time(db: Pick<Database, 'execute'>): Promise<number> {
    const { rows } = await db.execute<{ ms: number }>(sql`select ${this.clock()} as ms`);
    return Math.floor(Number(rows[0]?.ms));
  }

  async trimSubjects(prefix: string, keep: number): Promise<number> {
    // Chosen without a lock, then deleted in batches under it, so admissions get the lock between batches.
    const beyond = await this.db
      .select({ key: rateLimits.key })
      .from(rateLimits)
      .where(sql`starts_with(${rateLimits.subject}, ${prefix})`)
      .orderBy(desc(rateLimits.resetAt), rateLimits.key)
      .offset(keep);
    let total = 0;
    for (let i = 0; i < beyond.length; i += SWEEP_BATCH) {
      const keys = beyond.slice(i, i + SWEEP_BATCH).map(({ key }) => key);
      total += await this.clearing(
        and(inArray(rateLimits.key, keys), sql`starts_with(${rateLimits.subject}, ${prefix})`) as SQL,
      );
    }
    return total;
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
