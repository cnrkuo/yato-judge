/** At most `limit` events per key in each fixed window of `windowMs` milliseconds, from the key's first event. */
export interface RateRule {
  limit: number;
  windowMs: number;
}

/**
 * Counts events per key in fixed windows, in this process's memory. A key's
 * window starts at its first event and ends `rule.windowMs` later; the next
 * event after that starts a new window.
 *
 * At most `maxEntries` keys are kept: a new key beyond that forgets the one
 * counted least recently, so many distinct keys cannot use up the memory and a
 * key that keeps being counted, such as an account under attack, is the last
 * to be forgotten.
 */
export class RateLimiter {
  private readonly now: () => number;
  private readonly maxEntries: number;
  /** Least recently counted first. */
  private readonly entries = new Map<string, { count: number; resetAt: number }>();

  constructor({ now = Date.now, maxEntries = 100_000 }: { now?: () => number; maxEntries?: number } = {}) {
    this.now = now;
    this.maxEntries = maxEntries;
  }

  /** Milliseconds until `key` is under `rule.limit` again; 0 when it already is. */
  retryAfter(key: string, rule: RateRule): number {
    const entry = this.entries.get(key);
    if (!entry || entry.count < rule.limit) return 0;
    return Math.max(0, entry.resetAt - this.now());
  }

  /** Counts one event for `key`; returns how many its window now holds. */
  hit(key: string, rule: RateRule): number {
    const now = this.now();
    const current = this.entries.get(key);
    const entry = current && now < current.resetAt ? current : { count: 0, resetAt: now + rule.windowMs };
    entry.count++;
    // Removed first: counting a known key adds no key, so it pushes no other
    // key out, and setting it again moves it to the end of the Map.
    this.entries.delete(key);
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, entry);
    return entry.count;
  }

  /**
   * Takes back one event counted for `key` in its current window, for an
   * event counted when it was let through and found not to count after all.
   * Does nothing when there is none to take back, and leaves the key where it
   * is in the order of eviction.
   */
  forgive(key: string): void {
    const entry = this.entries.get(key);
    if (entry && entry.count > 0 && this.now() < entry.resetAt) entry.count--;
  }

  /** Forgets everything counted for `key`. */
  reset(key: string): void {
    this.entries.delete(key);
  }
}
