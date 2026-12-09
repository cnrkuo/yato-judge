import type { Admitted, RateCount, RateLimitStore } from '../modules/auth/rate-limit.repository.js';

/**
 * Rate-limit counts in memory, for unit tests that need `AuthLimits` without
 * a database. It keeps the contract of `RateLimitRepository`: the same tests
 * run against both (`rate-limit.repository.test.ts`).
 */
export class MemoryRateLimitStore implements RateLimitStore {
  private readonly entries = new Map<string, { count: number; startedAt: number; resetAt: number; subject?: string }>();

  /** `clock` stands for the database's clock. */
  constructor(private readonly clock: () => number = Date.now) {}

  async now(): Promise<number> {
    return this.clock();
  }

  async admit(counts: readonly RateCount[], now: number): Promise<Admitted> {
    const live = (key: string) => {
      const entry = this.entries.get(key);
      return entry && now < entry.resetAt ? entry : undefined;
    };
    const reached = counts.filter(({ key, rule }) => (live(key)?.count ?? 0) >= rule.limit);
    if (reached.length > 0 && reached.every(({ key, rule }) => (live(key)?.count ?? 0) > rule.limit)) {
      const refused = reached.map(({ key }) => {
        const entry = live(key);
        return { key, waitMs: (entry?.resetAt ?? now) - now, count: (entry?.count ?? 0) + 1 };
      });
      return { refused, windows: new Map() };
    }
    const windows = new Map<string, number>();
    const counted = (reached.length > 0 ? reached : counts).map(({ key, rule, subject }) => {
      const entry = live(key) ?? { count: 0, startedAt: now, resetAt: now + rule.windowMs, subject };
      // Refused before in this window: nothing more to add.
      if (entry.count > rule.limit) return { key, waitMs: entry.resetAt - now, count: entry.count + 1 };
      entry.count++;
      this.entries.set(key, entry);
      windows.set(key, entry.startedAt);
      return { key, waitMs: entry.resetAt - now, count: entry.count };
    });
    return { refused: reached.length > 0 ? counted : [], windows };
  }

  async forgive(key: string, window: number, now: number): Promise<void> {
    const entry = this.entries.get(key);
    if (entry && entry.count > 0 && now < entry.resetAt && entry.startedAt === window) entry.count--;
  }

  async clear(key: string): Promise<void> {
    this.entries.delete(key);
  }

  async clearSubjects(subjects: readonly string[]): Promise<number> {
    return this.deleteWhere(({ subject }) => subject !== undefined && subjects.includes(subject));
  }

  async clearAll(): Promise<number> {
    return this.deleteWhere(() => true);
  }

  async deleteExpired(now: number): Promise<number> {
    return this.deleteWhere(({ resetAt }) => resetAt <= now);
  }

  private deleteWhere(matches: (entry: { resetAt: number; subject?: string }) => boolean): number {
    let deleted = 0;
    for (const [key, entry] of this.entries) {
      if (matches(entry)) {
        this.entries.delete(key);
        deleted++;
      }
    }
    return deleted;
  }
}
