// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { UserLevel } from '@yato/contract';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { renderPage } from '~/testing/render';
import User from './user';

const profile = ({ solved = [], level = UserLevel.USER }: { solved?: number[]; level?: UserLevel } = {}) => ({
  username: 'alice',
  nickname: null,
  avatarUrl: null,
  introduction: null,
  level,
  createdAt: '2026-12-01T00:00:00.000Z',
  stats: { solvedProblemIds: solved, triedProblemIds: [], submissions: 0, accepted: 0 },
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

  it('links to each solved problem', async () => {
    await open(profile({ solved: [3, 8] }));
    expect(screen.getAllByRole('button').map((link) => link.getAttribute('href'))).toEqual([
      '/problems/3',
      '/problems/8',
    ]);
  });

  it.each([
    ['someone who has tried nothing', [], 'No problems tried yet.'],
    ['someone who solved all they tried', [3], 'Every problem tried so far is solved.'],
  ])('explains an empty unsolved list for %s', async (_, solved, text) => {
    await open(profile({ solved }));
    expect(screen.getByText(text)).toBeTruthy();
  });
});
