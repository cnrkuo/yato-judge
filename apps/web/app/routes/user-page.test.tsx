// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { UserLevel } from '@yato/contract';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { renderPage } from '~/testing/render';
import User from './user';

const profile = ({
  solved = [],
  tried = [],
  last = 0,
  level = UserLevel.USER,
}: {
  solved?: number[];
  tried?: number[];
  last?: number;
  level?: UserLevel;
} = {}) => ({
  username: 'alice',
  nickname: null,
  avatarUrl: null,
  introduction: null,
  level,
  createdAt: '2026-12-01T00:00:00.000Z',
  stats: { solvedProblemIds: solved, triedProblemIds: tried, lastProblemId: last, submissions: 0, accepted: 0 },
});

const open = (data: ReturnType<typeof profile>) =>
  renderPage(() => <User {...({ loaderData: data } as unknown as ComponentProps<typeof User>)} />);

describe('profile page', () => {
  it.each([
    [UserLevel.ROOT, 'Site owner'],
    [UserLevel.ADMIN, 'Administrator'],
    [UserLevel.BANNED, 'Banned'],
  ])('marks a user of level %i as %s', async (level, badge) => {
    await open(profile({ level }));
    expect(screen.getByText(badge)).toBeTruthy();
  });

  it('gives an ordinary user no badge', async () => {
    await open(profile());
    expect(screen.queryByText(/Site owner|Administrator|Banned/)).toBeNull();
  });

  it('shows the problem grid up to the last problem, linking the ones tried', async () => {
    await open(profile({ solved: [3], tried: [5], last: 8 }));
    const grid = within(screen.getByRole('list', { name: 'Problems' }));
    expect([
      grid.getAllByRole('listitem').length,
      grid.getAllByRole('link').map((a) => a.getAttribute('href')),
    ]).toEqual([8, ['/problems/3', '/problems/5']]);
  });

  it('says so instead of showing an empty grid when there are no problems', async () => {
    await open(profile({ last: 0 }));
    expect(screen.getByText('No problems yet.')).toBeTruthy();
  });
});
