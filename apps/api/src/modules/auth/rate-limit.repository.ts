import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, inArray, lte, type SQL, sql } from 'drizzle-orm';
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

/**
 * Where rate-limit counts are kept. A key's window starts at its first count
 * and ends `rule.windowMs` later; the first count after that starts a new one.
 * Times are the API's clock, in milliseconds.
 */
export interface RateLimitStore {
  /**
   * Counts an attempt, all or nothing: when none of `counts` is at its limit,
   * adds one to each and returns none. Otherwise the attempt is refused: adds
   * one only to those at their limit and returns them.
   */
  admit(counts: readonly RateCount[], now: number): Promise<Refusal[]>;
  /** Takes back one count of `key` in its current window; does nothing when there is none. */
  forgive(key: string, now: number): Promise<void>;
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
 * The rate-limit counts, in `rate_limits`, shared by every API instance.
 *
 * `admit` decides and counts in one transaction that first takes a single
 * advisory lock, so admissions run one at a time across all instances and
 * parallel attempts cannot all pass a limit. The transaction holds a few
 * short queries and never a password hash, so the queue stays short.
 */
@Injectable()
export class RateLimitRepository implements RateLimitStore {
  constructor(@Inject(DB) private readonly db: Database) {}

  async admit(counts: readonly RateCount[], now: number): Promise<Refusal[]> {
    if (counts.length === 0) return [];
    const at = new Date(now);
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('rate_limits'))`);
      const rows = await tx
        .select({ key: rateLimits.key, count: rateLimits.count, resetAt: rateLimits.resetAt })
        .from(rateLimits)
        .where(
          inArray(
            rateLimits.key,
            counts.map(({ key }) => key),
          ),
        );
      const live = new Map(rows.filter((row) => now < row.resetAt.getTime()).map((row) => [row.key, row.count]));
      const reached = counts.filter(({ key, rule }) => (live.get(key) ?? 0) >= rule.limit);

      const counted: Refusal[] = [];
      for (const { key, rule, subject } of reached.length > 0 ? reached : counts) {
        const [row] = await tx
          .insert(rateLimits)
          .values({ key, subject: subject ?? null, count: 1, resetAt: new Date(now + rule.windowMs) })
          .onConflictDoUpdate({
            target: rateLimits.key,
            set: {
              count: sql`case when ${rateLimits.resetAt} > ${at} then ${rateLimits.count} + 1 else 1 end`,
              resetAt: sql`case when ${rateLimits.resetAt} > ${at} then ${rateLimits.resetAt} else excluded.reset_at end`,
            },
          })
          .returning({ count: rateLimits.count, resetAt: rateLimits.resetAt });
        if (row) counted.push({ key, waitMs: row.resetAt.getTime() - now, count: row.count });
      }
      return reached.length > 0 ? counted : [];
    });
  }

  async forgive(key: string, now: number): Promise<void> {
    await this.db
      .update(rateLimits)
      .set({ count: sql`${rateLimits.count} - 1` })
      .where(and(eq(rateLimits.key, key), gt(rateLimits.count, 0), gt(rateLimits.resetAt, new Date(now))));
  }

  async clear(key: string): Promise<void> {
    await this.db.delete(rateLimits).where(eq(rateLimits.key, key));
  }

  async clearSubjects(subjects: readonly string[]): Promise<number> {
    if (subjects.length === 0) return 0;
    return this.deleteCounting(inArray(rateLimits.subject, [...subjects]));
  }

  async clearAll(): Promise<number> {
    return this.deleteCounting(sql`true`);
  }

  async deleteExpired(now: number): Promise<number> {
    return this.deleteCounting(lte(rateLimits.resetAt, new Date(now)));
  }

  /**
   * Deletes the rows `where` matches and counts them in the database: made-up
   * names can leave many rows, and none of their keys need to reach the API.
   */
  private async deleteCounting(where: SQL): Promise<number> {
    const { rows } = await this.db.execute<{ deleted: number }>(
      sql`with gone as (delete from ${rateLimits} where ${where} returning 1) select count(*)::int as deleted from gone`,
    );
    return rows[0]?.deleted ?? 0;
  }
}
