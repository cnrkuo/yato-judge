import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { type ContestNavData, contestClock } from '~/lib/contest-nav';
import { REFERENCE_HOME } from '~/lib/cpp-reference';
import { m } from '~/paraglide/messages';
import { css, LinkTabs, useRoot } from '~/ui';

export type { ContestNavData };

/** `?contest=<id>`, which keeps a page in its contest's context. */
export const inContest = (contest: { id: number } | null | undefined) => (contest ? `?contest=${contest.id}` : '');

const CLOCK_TICK_MS = 30_000;

/**
 * The time to the contest's start or end: the server's text first, then
 * fresh every 30 s. Every tick adds the browser's offset from the server's
 * clock, measured when the data arrived, so a wrong lab PC clock does not
 * show.
 */
function Clock({ contest }: { contest: ContestNavData }) {
  const [now, setNow] = useState(() => new Date(contest.serverNow));
  useEffect(() => {
    const offset = Date.parse(contest.serverNow) - Date.now();
    const tick = () => setNow(new Date(Date.now() + offset));
    tick();
    const timer = setInterval(tick, CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, [contest.serverNow]);
  return (
    <span className={css.contestClock} suppressHydrationWarning>
      {contestClock(contest, now)}
    </span>
  );
}

/**
 * Bar under the header on the pages a contest opened: the contest's name
 * and clock, and tabs for its problems, its scoreboard, the viewer's
 * submissions in it and the C++ reference. `current` marks the tab the page
 * is about.
 */
export function ContestBar({
  contest,
  current,
}: {
  contest: ContestNavData;
  current?: number | 'scoreboard' | 'submissions';
}) {
  const { user } = useRoot();
  const tabs = [
    ...contest.problems.map((problem) => ({
      to: `/problems/${problem.problemId}${inContest(contest)}`,
      label: problem.tag,
      title: problem.title,
      current: problem.problemId === current,
    })),
    ...(contest.scoreboard
      ? [{ to: `/contests/${contest.id}/scoreboard`, label: m.nav_scoreboard(), current: current === 'scoreboard' }]
      : []),
    ...(user && !contest.noSubmissions
      ? [
          {
            to: `/submissions?contest=${contest.id}&user=${encodeURIComponent(user.username)}`,
            label: m.nav_my_submissions(),
            current: current === 'submissions',
          },
        ]
      : []),
    // In a tab of its own, so that looking something up leaves the code being written alone.
    ...(contest.reference ? [{ to: REFERENCE_HOME, label: m.nav_cpp_reference(), current: false, newTab: true }] : []),
  ];
  return (
    <div className={css.contestBar}>
      <div className={css.contestBarName}>
        <Link to={`/contests/${contest.id}`} title={contest.title} className={css.contestBarTitle}>
          {contest.title}
        </Link>
        <Clock contest={contest} />
      </div>
      <div className={css.contestBarTabs}>
        <LinkTabs label={m.nav_contest({ title: contest.title })} tabs={tabs} />
      </div>
    </div>
  );
}
