import { ContestPhase } from '@yato/contract';
import { m } from '~/paraglide/messages';
import { formatNumber } from './time';

/** The contest a page belongs to, as `contestNav()` in `lib/contest-nav.server.ts` finds it. */
export interface ContestNavData {
  id: number;
  title: string;
  problems: { problemId: number; tag: string; title: string }[];
  /** Whether the viewer may open the scoreboard yet. */
  scoreboard: boolean;
  /** Whether the contest lets the viewer read the C++ reference now. */
  reference: boolean;
  phase: ContestPhase;
  /** ISO times. */
  startsAt: string;
  endsAt: string;
  /**
   * The server's time when the data was built (ISO). The bar counts from it,
   * not from the browser's clock, which a lab PC may have wrong.
   */
  serverNow: string;
  /** Set for a viewer who may not enter the contest, who has no submissions in it to list. */
  noSubmissions?: true;
}

/** What `ContestNavData` needs of a contest `api.contest.get` returned. */
interface ContestSource {
  title: string;
  phase: ContestPhase;
  canManage: boolean;
  canEnter: boolean;
  startAt: string;
  endAt: string;
  cppReference: boolean;
  problems: { problemId: number; tag: string; title: string; canOpen: boolean }[];
}

export function contestNavData(id: number, contest: ContestSource, serverNow: string): ContestNavData {
  return {
    id,
    title: contest.title,
    // Only those the viewer may open: hidden ones close when the contest ends.
    problems: contest.problems.filter((p) => p.canOpen).map(({ problemId, tag, title }) => ({ problemId, tag, title })),
    scoreboard: contest.canManage || contest.phase !== ContestPhase.PREPARING,
    reference:
      contest.cppReference && (contest.canManage || (contest.canEnter && contest.phase === ContestPhase.RUNNING)),
    phase: contest.phase,
    startsAt: contest.startAt,
    endsAt: contest.endAt,
    serverNow,
    ...(contest.canEnter ? {} : { noSubmissions: true as const }),
  };
}

const span = (minutes: number) =>
  minutes >= 60
    ? m.contest_clock_hours_minutes({
        hours: formatNumber(Math.floor(minutes / 60)),
        minutes: formatNumber(minutes % 60),
      })
    : m.contest_clock_minutes({ minutes: formatNumber(minutes) });

/**
 * The time to the contest's start or end, in whole minutes rounded up (so a
 * running contest never reads "0 min"), or "ended". The times decide, not
 * `phase` alone, so a page left open notices the end.
 */
export function contestClock(contest: Pick<ContestNavData, 'phase' | 'startsAt' | 'endsAt'>, now: Date): string {
  const t = now.getTime();
  const start = Date.parse(contest.startsAt);
  const end = Date.parse(contest.endsAt);
  if (contest.phase === ContestPhase.ENDED || t >= end) return m.contest_clock_ended();
  const minutes = (ms: number) => Math.ceil(ms / 60_000);
  if (t < start) return m.contest_starts_in({ time: span(minutes(start - t)) });
  return m.contest_ends_in({ time: span(minutes(end - t)) });
}
