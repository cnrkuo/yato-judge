/**
 * All times are shown and entered in one site-wide time zone (like the
 * legacy system, which was fixed to Asia/Taipei). Formatting with an
 * explicit zone also keeps server-rendered and hydrated markup identical.
 *
 * Time-zone arithmetic is done by date-fns with `@date-fns/tz`: a `TZDate`
 * is a zoned view of an instant, so formatting, rounding and adding days
 * follow that zone's calendar, including daylight-saving changes.
 */
import { TZDate } from '@date-fns/tz';
import { addDays, addHours, addYears, format, startOfHour } from 'date-fns';
import { m } from '~/paraglide/messages';
import { getLocale } from '~/paraglide/runtime';

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

export type LocalTime = { ok: true; iso: string } | { ok: false; error: string };

/**
 * Reads an `<input type="datetime-local">` value as wall-clock time in
 * `timeZone` and returns the instant as ISO UTC.
 *
 * - A date that does not exist (30 February) is refused.
 * - A time the clocks skip when daylight-saving time starts is refused.
 * - A time that happens twice when it ends means its first occurrence.
 */
export function parseLocalInput(value: string, timeZone: string): LocalTime {
  const match = LOCAL_INPUT.exec(value);
  if (!match) return { ok: false, error: m.time_invalid_input() };
  const [y, mo, d, h, mi, s] = match.slice(1).map((part) => Number(part ?? 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const calendar = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  if (calendar.getUTCMonth() !== mo - 1 || calendar.getUTCDate() !== d || calendar.getUTCHours() !== h) {
    return { ok: false, error: m.time_invalid_value({ value: value.replace('T', ' ') }) };
  }
  const zoned = TZDate.tz(timeZone, y, mo - 1, d, h, mi, s);
  // TZDate moves a skipped wall time forward; reading it back shows that.
  const written = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? '00'}`;
  if (format(zoned, "yyyy-MM-dd'T'HH:mm:ss") !== written) {
    return {
      ok: false,
      error: m.time_skipped({ value: value.replace('T', ' '), timeZone }),
    };
  }
  return { ok: true, iso: toUtcIso(zoned) };
}

/** ISO timestamp → `<input type="datetime-local">` value in `timeZone`. */
export const isoToLocalInput = (iso: string, timeZone: string) =>
  format(new TZDate(iso, timeZone), "yyyy-MM-dd'T'HH:mm");

const DATE_TIME = { year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23' } as const;

/**
 * The instant in `timeZone`, in the interface language. Versions of the
 * language data differ in the space they write (thin, narrow no-break or
 * ordinary); Node and the browser must agree or hydration fails, so every
 * one becomes ordinary.
 */
const formatZoned = (iso: string, timeZone: string, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(getLocale(), { timeZone, ...DATE_TIME, ...options })
    .format(new Date(iso))
    .replace(/[\u2009\u202F]/g, ' ');

/** A date and time to the second, in `timeZone`. */
export const formatDateTime = (iso: string, timeZone: string): string =>
  formatZoned(iso, timeZone, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** A date and time to the minute, in `timeZone`: for schedules. */
export const formatDateTimeMinutes = (iso: string, timeZone: string): string =>
  formatZoned(iso, timeZone, { hour: '2-digit', minute: '2-digit' });

/** A number as the interface language writes it: 1 234, 12,345. */
export const formatNumber = (value: number): string => new Intl.NumberFormat(getLocale()).format(value);

/** A fraction as a percentage, with one decimal: 0.5 → 50.0%. */
export const formatPercent = (value: number): string =>
  new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 1 }).format(value);

/** A fraction as a whole percentage: 0.5 → 50%. */
export const formatPercentWhole = (value: number): string =>
  new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 0 }).format(value);

/** The zone's offset at that instant: `UTC+08:00`, `UTC−05:00`, or `UTC`. */
export function formatOffset(iso: string, timeZone: string): string {
  const offset = format(new TZDate(iso, timeZone), 'xxx');
  return offset === '+00:00' ? 'UTC' : `UTC${offset.replace('-', '−')}`;
}

/** UTC ISO form (`…Z`) of an instant; a TZDate's own toISOString() writes its zone's offset. */
const toUtcIso = (date: Date) => new Date(date.getTime()).toISOString();

/** Default window of a new contest: five hours from the next full local hour, a day from now. */
export function defaultContestWindow(timeZone: string, now: number = Date.now()) {
  const start = addDays(startOfHour(addHours(TZDate.tz(timeZone, now), 1)), 1);
  return { startAt: toUtcIso(start), endAt: toUtcIso(addHours(start, 5)) };
}

/** Default window of a new training scoreboard: a year from the current local hour. */
export function defaultBoardWindow(timeZone: string, now: number = Date.now()) {
  const start = startOfHour(TZDate.tz(timeZone, now));
  return { startAt: toUtcIso(start), endAt: toUtcIso(addYears(start, 1)) };
}

/**
 * Time since the contest started, as on a scoreboard: `1:05` (h:mm), or
 * `1:05:09` with seconds.
 */
export function formatElapsed(totalSeconds: number, withSeconds = false): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const rest = String(seconds % 60).padStart(2, '0');
  return withSeconds ? `${hours}:${minutes}:${rest}` : `${hours}:${minutes}`;
}

/** A short wait in its largest whole unit: "45 s", "90 s", "2 min", "1 h". */
export function formatSeconds(seconds: number): string {
  if (seconds > 0 && seconds % 3600 === 0) return m.time_hours({ count: formatNumber(seconds / 3600) });
  if (seconds > 0 && seconds % 60 === 0) return m.time_minutes({ count: formatNumber(seconds / 60) });
  return m.time_seconds({ count: formatNumber(seconds) });
}

/** A span in its significant units, each in the plural form its count takes: "2 days 1 minute". */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [
    days ? m.time_days({ count: formatNumber(days) }) : '',
    hours ? m.time_hours_long({ count: formatNumber(hours) }) : '',
    minutes || (!days && !hours) ? m.time_minutes_long({ count: formatNumber(minutes) }) : '',
  ]
    .filter(Boolean)
    .join(' ');
}
