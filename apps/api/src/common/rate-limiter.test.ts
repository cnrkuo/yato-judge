import { beforeEach, describe, expect, it } from 'vitest';
import { RateLimiter } from './rate-limiter.js';

const RULE = { limit: 3, windowMs: 60_000 };

let t: number;
let limiter: RateLimiter;

beforeEach(() => {
  t = 0;
  limiter = new RateLimiter({ now: () => t });
});

describe('RateLimiter', () => {
  it('allows a key until it reaches its limit', () => {
    limiter.hit('a', RULE);
    limiter.hit('a', RULE);
    expect(limiter.retryAfter('a', RULE)).toBe(0);
    limiter.hit('a', RULE);
    expect(limiter.retryAfter('a', RULE)).toBe(60_000);
  });

  it('returns the count of the key in its window after each event', () => {
    expect([limiter.hit('a', RULE), limiter.hit('a', RULE), limiter.hit('a', RULE), limiter.hit('a', RULE)]).toEqual([
      1, 2, 3, 4,
    ]);
    t = 60_000;
    expect(limiter.hit('a', RULE)).toBe(1);
  });

  it('counts the window from the first event', () => {
    const rule = { limit: 2, windowMs: 60_000 };
    limiter.hit('a', rule);
    t = 30_000;
    limiter.hit('a', rule);
    expect(limiter.retryAfter('a', rule)).toBe(30_000);
  });

  it('frees a key when its window has passed', () => {
    for (let i = 0; i < 3; i++) limiter.hit('a', RULE);
    t = 59_999;
    expect(limiter.retryAfter('a', RULE)).toBe(1);
    t = 60_000;
    expect(limiter.retryAfter('a', RULE)).toBe(0);
    // The new window holds only this one event.
    limiter.hit('a', RULE);
    expect(limiter.retryAfter('a', RULE)).toBe(0);
  });

  it('forgets a key on reset', () => {
    for (let i = 0; i < 3; i++) limiter.hit('a', RULE);
    expect(limiter.retryAfter('a', RULE)).toBe(60_000);
    limiter.reset('a');
    expect(limiter.retryAfter('a', RULE)).toBe(0);
  });

  it('keeps keys apart', () => {
    for (let i = 0; i < 3; i++) limiter.hit('a', RULE);
    expect(limiter.retryAfter('a', RULE)).toBe(60_000);
    expect(limiter.retryAfter('b', RULE)).toBe(0);
  });

  it('holds at most maxEntries keys, forgetting the least recently counted', () => {
    const rule = { limit: 1, windowMs: 60_000 };
    limiter = new RateLimiter({ now: () => t, maxEntries: 2 });
    limiter.hit('a', rule);
    limiter.hit('b', rule);
    limiter.hit('c', rule);
    expect(limiter.retryAfter('a', rule)).toBe(0);
    expect(limiter.retryAfter('b', rule)).toBe(60_000);
    expect(limiter.retryAfter('c', rule)).toBe(60_000);
  });

  it('forgets the key counted least recently, not the one whose window started first', () => {
    const rule = { limit: 2, windowMs: 60_000 };
    limiter = new RateLimiter({ now: () => t, maxEntries: 2 });
    limiter.hit('a', rule);
    limiter.hit('b', rule);
    limiter.hit('a', rule);
    limiter.hit('c', rule);
    // `a` keeps both of its events...
    expect(limiter.retryAfter('a', rule)).toBe(60_000);
    // ...and `b` was forgotten, so one more event is only its first.
    limiter.hit('b', rule);
    expect(limiter.retryAfter('b', rule)).toBe(0);
  });

  it('restarts an expired key without forgetting another', () => {
    const long = { limit: 1, windowMs: 60_000 };
    const short = { limit: 1, windowMs: 10_000 };
    limiter = new RateLimiter({ now: () => t, maxEntries: 2 });
    limiter.hit('a', long);
    limiter.hit('b', short);
    t = 30_000;
    limiter.hit('b', short);
    expect(limiter.retryAfter('a', long)).toBe(30_000);
    expect(limiter.retryAfter('b', short)).toBe(10_000);
  });

  describe('forgive', () => {
    it('frees exactly one slot', () => {
      for (let i = 0; i < 3; i++) limiter.hit('a', RULE);
      expect(limiter.retryAfter('a', RULE)).toBe(60_000);
      limiter.forgive('a');
      expect(limiter.retryAfter('a', RULE)).toBe(0);
      limiter.hit('a', RULE);
      expect(limiter.retryAfter('a', RULE)).toBe(60_000);
    });

    it('leaves an unknown key unknown', () => {
      const rule = { limit: 1, windowMs: 60_000 };
      limiter = new RateLimiter({ now: () => t, maxEntries: 1 });
      limiter.hit('a', rule);
      limiter.forgive('b');
      // `b` took no slot from `a`...
      expect(limiter.retryAfter('a', rule)).toBe(60_000);
      // ...and none of its events was taken back in advance.
      limiter.hit('b', rule);
      expect(limiter.retryAfter('b', rule)).toBe(60_000);
    });

    it('does nothing once the window has passed', () => {
      for (let i = 0; i < 3; i++) limiter.hit('a', RULE);
      t = 60_000;
      limiter.forgive('a');
      for (let i = 0; i < 3; i++) limiter.hit('a', RULE);
      expect(limiter.retryAfter('a', RULE)).toBe(60_000);
    });

    it('never takes the count below zero', () => {
      const rule = { limit: 1, windowMs: 60_000 };
      limiter.hit('a', rule);
      limiter.forgive('a');
      limiter.forgive('a');
      limiter.hit('a', rule);
      expect(limiter.retryAfter('a', rule)).toBe(60_000);
    });

    it('does not move the key in eviction order', () => {
      const rule = { limit: 1, windowMs: 60_000 };
      limiter = new RateLimiter({ now: () => t, maxEntries: 2 });
      limiter.hit('a', rule);
      limiter.hit('b', rule);
      limiter.forgive('a');
      limiter.hit('c', rule);
      expect(limiter.retryAfter('b', rule)).toBe(60_000);
    });
  });
});
