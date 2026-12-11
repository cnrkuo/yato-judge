// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import { ContestPhase, Verdict } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import Home from './home';

const api = vi.hoisted(() => ({ problem: { list: vi.fn() }, contest: { list: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

const contest = (id: number, phase: ContestPhase) => ({
  id,
  title: `Contest ${id}`,
  phase,
  startAt: '2026-12-01T01:00:00.000Z',
  endAt: '2026-12-01T04:00:00.000Z',
});

/** Renders the page and lets both lists arrive: until then each looks empty. */
async function open() {
  await renderPage(() => <Home />);
  await act(() => Promise.all([api.problem.list.mock.results[0]?.value, api.contest.list.mock.results[0]?.value]));
}

beforeEach(() => {
  api.problem.list.mockReset().mockResolvedValue({ items: [] });
  api.contest.list.mockReset().mockResolvedValue({ items: [] });
});

describe('home page contests', () => {
  it('lists those not ended, in the reverse of the order the API gives', async () => {
    api.contest.list.mockResolvedValue({
      items: [contest(3, ContestPhase.PREPARING), contest(2, ContestPhase.RUNNING), contest(1, ContestPhase.ENDED)],
    });
    await open();
    await screen.findByRole('link', { name: 'Contest 2' });
    expect(screen.getAllByRole('link', { name: /^Contest \d/ }).map((link) => link.textContent)).toEqual([
      'Contest 2',
      'Contest 3',
    ]);
  });

  const shown = (iso: string) =>
    new Intl.DateTimeFormat('en', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(iso));
  it.each([
    ['running', ContestPhase.RUNNING, `Ends ${shown('2026-12-01T04:00:00.000Z')}`],
    ['upcoming', ContestPhase.PREPARING, `Starts ${shown('2026-12-01T01:00:00.000Z')}`],
  ])('says when a %s contest changes', async (_, phase, when) => {
    api.contest.list.mockResolvedValue({ items: [contest(1, phase)] });
    await open();
    const item = (await screen.findByRole('link', { name: 'Contest 1' })).closest('li');
    expect(item?.textContent).toContain(when);
  });

  it('says when none are scheduled', async () => {
    await open();
    expect(await screen.findByText('No contests are scheduled.')).toBeTruthy();
  });
});

describe('home page problems', () => {
  it("shows the viewer's verdict only on problems they have tried", async () => {
    api.problem.list.mockResolvedValue({
      items: [
        { id: 1, title: 'Sum', myVerdict: Verdict.AC },
        { id: 2, title: 'Paths', myVerdict: null },
      ],
    });
    await open();
    await screen.findByRole('link', { name: 'Sum' });
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['#1SumAC', '#2Paths']);
  });

  it('says when none are published', async () => {
    await open();
    expect(await screen.findByText('No problems have been published yet.')).toBeTruthy();
  });
});
