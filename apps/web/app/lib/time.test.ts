import { describe, expect, it, vi } from 'vitest';
import { withLocale } from './locale.server';
import {
  formatDateTime,
  formatDateTimeMinutes,
  formatDuration,
  formatElapsed,
  formatNumber,
  formatOffset,
  formatSeconds,
} from './time';

describe('formatDateTime', () => {
  it('writes the instant in the site zone', () => {
    const instant = new Date('2026-11-12T09:30:05Z');
    const options = {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    } as const;
    expect(formatDateTime('2026-11-12T09:30:05Z', 'Asia/Taipei')).toBe(
      new Intl.DateTimeFormat('en', { ...options, timeZone: 'Asia/Taipei' }).format(instant),
    );
  });

  it('writes a zh-TW time with an ordinary space between date and time', async () => {
    const chinese = await withLocale(
      new Request('http://judge.test/', { headers: { 'accept-language': 'zh-TW' } }),
      async () => formatDateTime('2026-11-12T09:30:05Z', 'Asia/Taipei'),
    );
    expect(chinese).toBe('2026/11/12 17:30:05');
  });

  it('keeps languages and zones apart, whichever came first', async () => {
    const instant = '2026-11-12T09:30:05Z';
    const inChinese = (work: () => string) =>
      withLocale(new Request('http://judge.test/', { headers: { 'accept-language': 'zh-TW' } }), async () => work());
    expect([
      formatDateTime(instant, 'Asia/Taipei'),
      await inChinese(() => formatDateTime(instant, 'Asia/Taipei')),
      formatDateTime(instant, 'UTC'),
      formatDateTimeMinutes(instant, 'UTC'),
      formatDateTime(instant, 'Asia/Taipei'),
    ]).toEqual([
      '11/12/2026, 17:30:05',
      '2026/11/12 17:30:05',
      '11/12/2026, 09:30:05',
      '11/12/2026, 09:30',
      '11/12/2026, 17:30:05',
    ]);
  });
});

describe('formatOffset', () => {
  it("names the zone's offset at that instant", () => {
    expect(formatOffset('2026-11-12T09:30:05Z', 'Asia/Taipei')).toBe('UTC+08:00');
    expect(formatOffset('2026-01-15T12:00:00Z', 'America/New_York')).toBe('UTC−05:00');
    expect(formatOffset('2026-07-15T12:00:00Z', 'America/New_York')).toBe('UTC−04:00');
    expect(formatOffset('2026-07-15T12:00:00Z', 'Asia/Kolkata')).toBe('UTC+05:30');
  });

  it('is plain UTC without an offset, in any zone that has none then', () => {
    expect(formatOffset('2026-07-15T12:00:00Z', 'UTC')).toBe('UTC');
    expect(formatOffset('2026-07-15T12:00:00Z', 'Africa/Abidjan')).toBe('UTC');
    expect(formatOffset('2026-01-15T12:00:00Z', 'Europe/London')).toBe('UTC');
    expect(formatOffset('2026-07-15T12:00:00Z', 'Europe/London')).toBe('UTC+01:00');
  });
});

describe('formatSeconds', () => {
  it('names a wait in its largest whole unit', () => {
    expect(formatSeconds(0)).toBe('0 s');
    expect(formatSeconds(45)).toBe('45 s');
    expect(formatSeconds(90)).toBe('90 s');
    expect(formatSeconds(120)).toBe('2 min');
    expect(formatSeconds(3600)).toBe('1 h');
  });
});

describe('formatDuration', () => {
  it('prints the significant units, each in its singular or plural form', () => {
    expect(formatDuration(0)).toBe('0 minutes');
    expect(formatDuration(60)).toBe('1 minute');
    expect(formatDuration(120)).toBe('2 minutes');
    expect(formatDuration(5 * 3600)).toBe('5 hours');
    expect(formatDuration(90 * 60)).toBe('1 hour 30 minutes');
    expect(formatDuration(2 * 86400 + 60)).toBe('2 days 1 minute');
    expect(formatDuration(-30)).toBe('0 minutes');
  });
});

describe('formatElapsed', () => {
  it('shows hours and minutes since the start, with seconds on request', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(65 * 60 + 9)).toBe('1:05');
    expect(formatElapsed(65 * 60 + 9, true)).toBe('1:05:09');
    expect(formatElapsed(26 * 3600)).toBe('26:00');
  });
});

describe('formatDateTimeMinutes', () => {
  it('writes the wall-clock time in the zone, to the minute', () => {
    const instant = new Date('2026-11-23T04:00:59Z');
    const options = {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    } as const;
    expect(formatDateTimeMinutes('2026-11-23T04:00:59Z', 'Asia/Taipei')).toBe(
      new Intl.DateTimeFormat('en', { ...options, timeZone: 'Asia/Taipei' }).format(instant),
    );
  });
});

describe('formatNumber', () => {
  it('makes one formatter for all the numbers of a page', () => {
    const made = vi.spyOn(Intl, 'NumberFormat');
    const written = Array.from({ length: 100 }, (_, i) => formatNumber(i * 1000));
    expect([written.at(-1), made.mock.calls.length <= 1]).toEqual(['99,000', true]);
    made.mockRestore();
  });
});
