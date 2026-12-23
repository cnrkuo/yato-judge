// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { ContestPhase, ContestProblemState, ContestStyle, RegisterType, TeamState, UserLevel } from '@yato/contract';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRefreshAt } from '~/lib/revalidate';
import { renderPage } from '~/testing/render';
import { css } from '~/ui';
import Contest from './contest';

// The timer has its own tests; here only the moment the page picks matters.
vi.mock('~/lib/revalidate', () => ({ useRefreshAt: vi.fn() }));

const contest = (overrides: Record<string, unknown> = {}) => ({
  id: 9,
  title: 'Weekly',
  description: '',
  phase: ContestPhase.RUNNING,
  style: ContestStyle.ICPC,
  startAt: '2026-12-01T01:00:00.000Z',
  endAt: '2026-12-01T04:00:00.000Z',
  registerType: RegisterType.OPEN,
  myState: TeamState.NOT_REGISTERED,
  canManage: false,
  canEnter: false,
  problems: [] as object[],
  penaltySec: 1200,
  languages: [],
  cppReference: false,
  submitCooldownSec: 0,
  freezeSec: 0,
  participants: 0,
  owner: { id: 2, username: 'teacher' },
  ...overrides,
});

const problem = (overrides: Record<string, unknown> = {}) => ({
  problemId: 12,
  tag: 'A',
  title: 'Sum',
  canOpen: true,
  state: ContestProblemState.NORMAL,
  variant: 1,
  variants: 1,
  ...overrides,
});

const open = (overrides: Record<string, unknown> = {}, { loggedIn = true } = {}) => {
  const props = { loaderData: contest(overrides) } as unknown as ComponentProps<typeof Contest>;
  return renderPage(() => <Contest {...props} />, {
    root: { user: loggedIn ? { id: 1, username: 'alice', level: UserLevel.USER } : null },
  });
};

beforeEach(() => {
  vi.mocked(useRefreshAt).mockReset();
});

describe('contest page registration', () => {
  it.each([
    ['waiting', TeamState.PENDING, 'Your registration is waiting for approval by an administrator.'],
    ['rejected', TeamState.REJECTED, 'Your registration was rejected.'],
    ['disqualified', TeamState.DROPPED, 'You have been disqualified from this contest.'],
    ['accepted', TeamState.ACCEPTED, 'You are registered.'],
    ['unofficial', TeamState.UNOFFICIAL, 'You are registered as an unofficial participant.'],
  ])('tells a viewer who is %s so', async (_, myState, text) => {
    await open({ myState });
    expect(screen.getByRole('status').textContent).toBe(text);
  });

  it.each([
    ['after the contest', { phase: ContestPhase.ENDED }, 'This contest has ended.'],
    ['by invitation', { registerType: RegisterType.CLOSED }, 'Registration is by invitation only.'],
  ])('offers no registration %s, and says why', async (_, given, why) => {
    await open(given);
    expect([screen.queryByRole('button', { name: 'Register' }), screen.queryByText(why, { exact: false })]).toEqual([
      null,
      expect.anything(),
    ]);
  });

  it('asks a guest to log in and come back', async () => {
    await open({}, { loggedIn: false });
    expect(screen.getByRole('link', { name: 'Log in' }).getAttribute('href')).toBe('/login?next=/contests/9');
  });

  it('asks for the password of a contest that has one', async () => {
    await open({ registerType: RegisterType.PASSWORD });
    expect(screen.getByLabelText('Contest password')).toBeTruthy();
  });

  it('asks for no password otherwise', async () => {
    await open();
    expect(screen.queryByLabelText('Contest password')).toBeNull();
  });
});

describe('contest page problems', () => {
  it('opens a problem inside the contest', async () => {
    await open({ canEnter: true, problems: [problem()] });
    expect(screen.getByRole('link', { name: 'Sum' }).getAttribute('href')).toBe('/problems/12?contest=9');
  });

  it('names a problem the viewer may no longer open, without a link', async () => {
    await open({ canEnter: true, problems: [problem({ canOpen: false })] });
    const row = screen.getByText(/no longer available/).closest('tr') as HTMLElement;
    expect(within(row).queryByRole('link')).toBeNull();
  });

  it.each([
    [ContestProblemState.READONLY, 'submissions closed'],
    [ContestProblemState.HIDDEN, 'hidden from participants'],
  ])('marks a problem in state %i as "%s"', async (state, mark) => {
    await open({ canEnter: true, problems: [problem({ state })] });
    expect(screen.getByText(mark)).toBeTruthy();
  });

  it('keeps them from viewers who may not enter', async () => {
    await open({ canEnter: false, problems: [problem()] });
    expect(screen.queryByRole('link', { name: 'Sum' })).toBeNull();
  });
});

describe('contest page', () => {
  it.each([
    ['before the start, from participants', ContestPhase.PREPARING, false, false],
    ['before the start, to managers', ContestPhase.PREPARING, true, true],
    ['once running, to everyone', ContestPhase.RUNNING, false, true],
  ])('shows the scoreboard button %s: %s', async (_, phase, canManage, shown) => {
    await open({ phase, canManage });
    expect(screen.queryByRole('link', { name: 'Scoreboard' }) !== null).toBe(shown);
  });

  it.each([true, false])('offers to edit only to managers (manager: %s)', async (canManage) => {
    await open({ canManage });
    expect(screen.queryByRole('link', { name: 'Edit' }) !== null).toBe(canManage);
  });

  it('Edit is a link', async () => {
    await open({ canManage: true });
    const edit = screen.getByRole('link', { name: 'Edit' });
    expect([
      edit.getAttribute('href'),
      edit.getAttribute('role'),
      screen.queryByRole('button', { name: 'Edit' }),
    ]).toEqual(['/edit', null, null]);
  });

  it('Register stays the primary button', async () => {
    await open();
    expect(screen.getByRole('button', { name: 'Register' }).className).toBe(css.button());
  });

  it.each([
    ['a user who may enter', true, true, '/submissions?contest=9&user=alice'],
    ['a user who may not enter', false, true, null],
    ['a guest', true, false, null],
  ])('offers %s the link to their own submissions only if they may enter', async (_, canEnter, loggedIn, href) => {
    await open({ canEnter }, { loggedIn });
    expect(screen.queryByRole('link', { name: 'My submissions' })?.getAttribute('href') ?? null).toBe(href);
  });

  it.each([
    ['its start, while upcoming', ContestPhase.PREPARING, '2026-12-01T01:00:00.000Z'],
    ['its end, while running', ContestPhase.RUNNING, '2026-12-01T04:00:00.000Z'],
    ['no moment, once ended', ContestPhase.ENDED, null],
  ])('reloads at %s', async (_, phase, instant) => {
    await open({ phase });
    expect(vi.mocked(useRefreshAt).mock.lastCall?.[0]).toBe(instant);
  });
});
