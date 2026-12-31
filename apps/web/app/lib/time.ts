/**
 * How times, spans and numbers are written. All times are shown in one
 * site-wide time zone (like the legacy system, which was fixed to
 * Asia/Taipei). Formatting with an explicit zone also keeps server-rendered
 * and hydrated markup identical. ./local-time reads them from forms.
 */
import { m } from '~/paraglide/messages';
import { getLocale } from '~/paraglide/runtime';

/**
 * The `Intl` formatter `create` makes, one for each language and zone. A page
 * writes hundreds of dates and numbers, and making a formatter takes some
 * thirty times as long as using it.
 */
function kept<Formatter>(create: (locale: string, timeZone?: string) => Formatter) {
  const made = new Map<string, Formatter>();
  return (timeZone?: string): Formatter => {
    const locale = getLocale();
    const key = `${locale} ${timeZone}`;
    let formatter = made.get(key);
    if (!formatter) {
      formatter = create(locale, timeZone);
      made.set(key, formatter);
    }
    return formatter;
  };
}

const MINUTES = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
} as const;

const toMinute = kept((locale, timeZone) => new Intl.DateTimeFormat(locale, { timeZone, ...MINUTES }));
const toSecond = kept(
  (locale, timeZone) => new Intl.DateTimeFormat(locale, { timeZone, ...MINUTES, second: '2-digit' }),
);
const offset = kept((_, timeZone) => new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' }));
const number = kept((locale) => new Intl.NumberFormat(locale));
const percent = kept((locale) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }));
const percentWhole = kept((locale) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }));

/**
 * Versions of the language data differ in the space they write (thin, narrow
 * no-break or ordinary); Node and the browser must agree or hydration fails,
 * so every one becomes ordinary.
 */
const write = (formatter: Intl.DateTimeFormat, iso: string): string =>
  formatter.format(new Date(iso)).replace(/[\u2009\u202F]/g, ' ');

/** A date and time to the second, in `timeZone`. */
export const formatDateTime = (iso: string, timeZone: string): string => write(toSecond(timeZone), iso);

/** A date and time to the minute, in `timeZone`: for schedules. */
export const formatDateTimeMinutes = (iso: string, timeZone: string): string => write(toMinute(timeZone), iso);

/** A number as the interface language writes it: 1 234, 12,345. */
export const formatNumber = (value: number): string => number().format(value);

/** A fraction as a percentage, with one decimal: 0.5 → 50.0%. */
export const formatPercent = (value: number): string => percent().format(value);

/** A fraction as a whole percentage: 0.5 → 50%. */
export const formatPercentWhole = (value: number): string => percentWhole().format(value);

/** The zone's offset at that instant: `UTC+08:00`, `UTC−05:00`, or `UTC`. */
export function formatOffset(iso: string, timeZone: string): string {
  // "GMT-05:00". Without an offset, some versions of the language data write "GMT", others "GMT+00:00".
  const name = offset(timeZone)
    .formatToParts(new Date(iso))
    .find((part) => part.type === 'timeZoneName')?.value;
  return `UTC${name?.replace(/^GMT|[+-]00:00$/g, '').replace('-', '−') ?? ''}`;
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
