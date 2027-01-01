// @vitest-environment jsdom

import { act, screen, within } from '@testing-library/react';
import { ContestPhase, UserLevel } from '@yato/contract';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contestClock } from '~/lib/contest-nav';
import { renderPage } from '~/testing/render';
import { rulesOf } from '~/testing/styles';
import { ContestBar, type ContestNavData, inContest } from './contest-nav';
import * as css from './contest-nav.css';

const contest: ContestNavData = {
  id: 9,
  title: 'Weekly',
  problems: [
    { problemId: 12, tag: 'A', title: 'Sum' },
    { problemId: 15, tag: 'B', title: 'Paths' },
  ],
  scoreboard: true,
  reference: false,
  phase: ContestPhase.RUNNING,
  startsAt: '2026-12-14T09:00:00.000Z',
  endsAt: '2026-12-14T12:00:00.000Z',
  serverNow: '2026-12-14T10:00:00.000Z',
};

const user = { id: 1, username: 'ann lee', level: UserLevel.USER };

const at = (iso: string) => new Date(iso);
const minutesFrom = (now: Date, minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

afterEach(() => {
  vi.useRealTimers();
});

describe('ContestBar', () => {
  it('puts the tabs under the contest name on a phone, so the name keeps its room', () => {
    expect(rulesOf(css.bar).map(({ media, style }) => [media, style.flexDirection])).toEqual([
      ['', 'column'],
      ['(min-width: 768px)', 'row'],
    ]);
  });

  it("draws a tab's focus ring inside it, as the sideways scroller would clip an outer one", () => {
    const ring = rulesOf(css.tabs).find(({ selector }) => selector.endsWith('a:focus-visible'));
    expect([rulesOf(css.tabs)[0]?.style.overflowX, ring?.style.outlineOffset]).toEqual(['auto', '-2px']);
  });

  it('shows the letters, Scoreboard and My submissions as tabs, the current one marked', async () => {
    await renderPage(() => <ContestBar contest={contest} current={15} />, { root: { user } });
    const tabs = within(screen.getByRole('navigation', { name: 'Contest: Weekly' }));
    expect(
      tabs.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')]),
    ).toEqual([
      ['A', '/problems/12?contest=9', null],
      ['B', '/problems/15?contest=9', 'page'],
      ['Scoreboard', '/contests/9/scoreboard', null],
      ['My submissions', '/submissions?contest=9&user=ann%20lee', null],
    ]);
  });

  it('marks the scoreboard tab when the page is the scoreboard', async () => {
    await renderPage(() => <ContestBar contest={contest} current="scoreboard" />);
    expect(screen.getByRole('link', { name: 'Scoreboard' }).getAttribute('aria-current')).toBe('page');
  });

  it('hides the Scoreboard tab while scoreboard is false', async () => {
    await renderPage(() => <ContestBar contest={{ ...contest, scoreboard: false }} />);
    expect(screen.queryByRole('link', { name: 'Scoreboard' })).toBeNull();
  });

  it('offers guests no submissions of their own', async () => {
    await renderPage(() => <ContestBar contest={contest} />);
    expect(screen.queryByRole('link', { name: 'My submissions' })).toBeNull();
  });

  it('opens the C++ reference in a new browser tab', async () => {
    await renderPage(() => <ContestBar contest={{ ...contest, reference: true }} />);
    const link = screen.getByRole('link', { name: 'C++ reference' });
    expect([link.getAttribute('href'), link.getAttribute('target')]).toEqual(['/reference/en/index.html', '_blank']);
  });

  it('a 60-character contest title truncates and keeps its full text in title', async () => {
    const title = 'W'.repeat(60);
    await renderPage(() => <ContestBar contest={{ ...contest, title }} />);
    const link = screen.getByRole('link', { name: title });
    expect([link.getAttribute('title'), link.className.includes('truncate')]).toEqual([title, true]);
  });

  it('the bar refreshes its clock every 30 s and flips to ended when the end passes', async () => {
    const now = at('2026-12-14T10:00:00.000Z');
    vi.useFakeTimers({ now, toFake: ['Date', 'setInterval', 'clearInterval'] });
    const live = {
      ...contest,
      startsAt: minutesFrom(now, -60),
      endsAt: new Date(now.getTime() + 40_000).toISOString(),
      serverNow: now.toISOString(),
    };
    await renderPage(() => <ContestBar contest={live} />);
    expect(screen.getByText('ends in 1 min')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText('ends in 1 min')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText('ended')).toBeTruthy();
  });

  it('counts from the server time when the browser clock is hours off, before and after a tick', async () => {
    const serverNow = at('2026-12-14T10:00:00.000Z');
    vi.useFakeTimers({ now: at('2026-12-14T18:00:00.000Z'), toFake: ['Date', 'setInterval', 'clearInterval'] });
    const skewed = { ...contest, startsAt: minutesFrom(serverNow, -60), endsAt: minutesFrom(serverNow, 83) };
    await renderPage(() => <ContestBar contest={{ ...skewed, serverNow: serverNow.toISOString() }} />);
    expect(screen.getByText('ends in 1 h 23 min')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText('ends in 1 h 23 min')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30 * 60_000));
    expect(screen.getByText('ends in 53 min')).toBeTruthy();
  });
});

describe('contestClock', () => {
  const now = at('2026-12-14T10:00:00.000Z');
  const times = (startMin: number, endMin: number) => ({
    startsAt: minutesFrom(now, startMin),
    endsAt: minutesFrom(now, endMin),
  });

  it('a running contest reads "ends in 1 h 23 min"', () => {
    expect(contestClock({ phase: ContestPhase.RUNNING, ...times(-10, 83) }, now)).toBe('ends in 1 h 23 min');
  });

  it('a contest that has not started reads "starts in 2 h 10 min"', () => {
    expect(contestClock({ phase: ContestPhase.PREPARING, ...times(130, 300) }, now)).toBe('starts in 2 h 10 min');
  });

  it('a finished contest reads "ended"', () => {
    expect(contestClock({ phase: ContestPhase.ENDED, ...times(-300, -10) }, now)).toBe('ended');
  });

  it('under an hour reads in minutes only', () => {
    expect(contestClock({ phase: ContestPhase.RUNNING, ...times(-10, 45) }, now)).toBe('ends in 45 min');
  });
});

describe('inContest', () => {
  it('keeps a page in its contest, and adds nothing outside one', () => {
    expect([inContest({ id: 9 }), inContest(null)]).toEqual(['?contest=9', '']);
  });
});
