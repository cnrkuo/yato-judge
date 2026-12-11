// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { ContestPhase, ContestStyle, UserLevel } from '@yato/contract';
import type { ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import Boards from './boards';
import Contests from './contests';

const api = vi.hoisted(() => ({ contest: { list: vi.fn() }, board: { list: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

const list = (items: object[]) => ({ items, page: 1, pageSize: 50, total: items.length });

const open = (Page: ComponentType, level: UserLevel | null = null) =>
  renderPage(Page, { root: { user: level === null ? null : { id: 1, username: 'alice', level } } });

beforeEach(() => {
  api.contest.list.mockReset().mockResolvedValue(list([]));
  api.board.list.mockReset().mockResolvedValue(list([]));
});

describe.each([
  ['contest', Contests, 'New contest', 'No contests yet.'],
  ['scoreboard', Boards, 'New scoreboard', 'No scoreboards yet.'],
])('%s list page', (_, Page, create, empty) => {
  it('offers administrators a new one', async () => {
    await open(Page, UserLevel.ADMIN);
    expect(screen.getByRole('button', { name: create })).toBeTruthy();
  });

  it('offers other users none', async () => {
    await open(Page, UserLevel.USER);
    expect(screen.queryByRole('button', { name: create })).toBeNull();
  });

  it('says when there are none', async () => {
    await open(Page);
    // The pager arrives with the data; before that the list only looks empty.
    await screen.findByRole('navigation', { name: 'Pagination' });
    expect(screen.getByText(empty)).toBeTruthy();
  });
});

describe('contest list page', () => {
  it.each([
    ['ICPC', ContestStyle.ICPC],
    ['IOI', ContestStyle.IOI],
  ])('shows the length and the rules of an %s contest', async (rules, style) => {
    api.contest.list.mockResolvedValue(
      list([
        {
          id: 4,
          title: 'Weekly',
          phase: ContestPhase.ENDED,
          style,
          startAt: '2026-12-01T01:00:00.000Z',
          endAt: '2026-12-01T04:00:00.000Z',
          participants: 12,
        },
      ]),
    );
    await open(Contests);
    const row = (await screen.findByRole('link', { name: 'Weekly' })).closest('tr') as HTMLElement;
    const cells = within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells.slice(3, 5)).toEqual(['3 hours', rules]);
  });
});

describe('scoreboard list page', () => {
  it('links each scoreboard and counts its users and problems', async () => {
    api.board.list.mockResolvedValue(
      list([
        {
          id: 2,
          title: 'Training',
          startAt: '2026-12-01T00:00:00.000Z',
          endAt: '2026-12-31T00:00:00.000Z',
          users: 12,
          problems: 5,
        },
      ]),
    );
    await open(Boards);
    const link = await screen.findByRole('link', { name: 'Training' });
    const cells = within(link.closest('tr') as HTMLElement)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect([link.getAttribute('href'), cells.slice(3)]).toEqual(['/scoreboards/2', ['12', '5']]);
  });
});
