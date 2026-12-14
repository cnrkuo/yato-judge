// @vitest-environment jsdom

import { ORPCError } from '@orpc/client';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UserLevel, Verdict } from '@yato/contract';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from '~/ui';
import Board from './board';

const api = vi.hoisted(() => ({ board: { get: vi.fn(), join: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

type Cell = { verdict: Verdict | null; score: number };

const row = (cell: Cell) => ({ user: { id: 3, username: 'ann' }, cells: [cell], score: 0, accepted: 0 });

const board = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  title: 'Class',
  startAt: '2026-01-01T00:00:00Z',
  endAt: '2026-02-01T00:00:00Z',
  owner: { id: 2, username: 'teacher' },
  announce: '',
  allowJoin: false,
  canManage: false,
  canJoin: false,
  problems: [{ problemId: 7, title: 'Sum', note: '' }],
  rows: [row({ verdict: null, score: 0 })],
  ...overrides,
});

async function open(overrides: Record<string, unknown> = {}) {
  api.board.get.mockResolvedValue(board(overrides));
  const props = { loaderData: { id: 1, announce: '' } } as unknown as ComponentProps<typeof Board>;
  await renderPage(() => <Board {...props} />, { root: { user: { id: 3, username: 'ann', level: UserLevel.USER } } });
  await screen.findByRole('heading', { name: 'Class' });
}

/** The cell of the only problem in ann's row. */
const cell = () => {
  const tr = screen.getByRole('link', { name: 'ann' }).closest('tr') as HTMLElement;
  return within(tr).getAllByRole('cell').at(-1) as HTMLElement;
};

beforeEach(() => {
  api.board.get.mockReset();
  api.board.join.mockReset();
});

describe('Board', () => {
  it('names a problem whose title is withheld from the viewer', async () => {
    await open({ problems: [{ problemId: 7, title: null, note: '' }] });
    await userEvent.hover(screen.getByRole('link', { name: '7' }));
    expect(await screen.findByRole('tooltip')).toHaveProperty('textContent', 'Hidden problem');
  });

  it('links a result to the submissions behind it', async () => {
    await open({ rows: [row({ verdict: Verdict.WA, score: 33.3333 })] });
    const link = within(cell()).getByRole('link');
    expect([link.getAttribute('href'), link.textContent]).toEqual(['/submissions?user=ann&problem=7', 'WA33.33']);
  });

  it.each([
    ['solved', { verdict: Verdict.AC, score: 100 }, css.toneFill.success],
    ['partly solved', { verdict: Verdict.WA, score: 40 }, css.toneFill.warning],
    ['failed', { verdict: Verdict.WA, score: 0 }, css.toneFill.danger],
  ])('tints a problem %s', async (_, given, tone) => {
    await open({ rows: [row(given)] });
    expect(cell().firstElementChild?.className).toContain(tone);
  });

  it.each([
    ['to join', 'canJoin', 'button', 'Join'],
    ['to edit', 'canManage', 'link', 'Edit'],
  ] as const)('offers %s only to those who may', async (_, permission, role, name) => {
    const offered: boolean[] = [];
    for (const allowed of [true, false]) {
      await open({ [permission]: allowed });
      offered.push(screen.queryByRole(role, { name }) !== null);
      cleanup();
    }
    expect(offered).toEqual([true, false]);
  });

  it('Edit is a link and Join is primary', async () => {
    await open({ canJoin: true, canManage: true });
    expect([
      screen.getByRole('link', { name: 'Edit' }).getAttribute('href'),
      screen.queryByRole('button', { name: 'Edit' }),
      screen.getByRole('button', { name: 'Join' }).className,
    ]).toEqual(['/edit', null, css.button()]);
  });

  it('joins the viewer to the board and confirms', async () => {
    api.board.join.mockResolvedValue({ ok: true });
    await open({ canJoin: true });
    await userEvent.click(screen.getByRole('button', { name: 'Join' }));
    await screen.findByText('You have joined this scoreboard.');
    expect(api.board.join.mock.calls[0]?.[0]).toEqual({ id: 1 });
  });

  it('says why joining failed', async () => {
    api.board.join.mockRejectedValue(new ORPCError('FORBIDDEN', { message: 'This scoreboard is closed' }));
    await open({ canJoin: true });
    await userEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This scoreboard is closed.');
  });

  it.each([
    [true, 'Nobody is on this scoreboard yet. Use Join to add yourself.'],
    [false, 'Nobody is on this scoreboard yet.'],
  ])('describes an empty board when the viewer may join: %s', async (canJoin, text) => {
    await open({ canJoin, rows: [] });
    expect(screen.getByText(/Nobody is on this scoreboard/).textContent).toBe(text);
  });
});
