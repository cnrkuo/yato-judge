// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import { Verdict } from '@yato/contract';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import Submissions from './submissions';

const api = vi.hoisted(() => ({ submission: { list: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

const submission = (verdict: Verdict) => ({
  id: 41,
  createdAt: '2026-12-01T09:00:00.000Z',
  user: { id: 1, username: 'alice' },
  problem: { id: 3, title: 'Sum' },
  verdict,
  score: 0,
  timeMs: 0,
  memoryKb: 0,
  language: 'py3',
});

const list = (...items: ReturnType<typeof submission>[]) =>
  api.submission.list.mockResolvedValue({ items, page: 1, pageSize: 50, total: items.length });

const contest = { id: 9, title: 'Weekly', problems: [], scoreboard: false };

const open = ({ url = '/', inContest = false } = {}) => {
  const props = { loaderData: { contest: inContest ? contest : null } } as ComponentProps<typeof Submissions>;
  return renderPage(() => <Submissions {...props} />, { url });
};

const clearLink = () => screen.queryByRole('link', { name: 'Clear filters' })?.getAttribute('href') ?? null;

beforeEach(() => {
  api.submission.list.mockReset();
  list();
});

describe('submission list page', () => {
  it.each([
    ['without filters', { url: '/' }, null],
    ['with a filter', { url: '/?user=alice' }, '/submissions'],
    ['with a filter in a contest', { url: '/?contest=9&user=alice', inContest: true }, '/submissions?contest=9'],
  ])('offers to clear the filters %s, to %s', async (_, given, href) => {
    await open(given);
    expect(clearLink()).toBe(href);
  });

  it('Clear is a link', async () => {
    await open({ url: '/?user=alice' });
    expect([
      screen.queryByRole('button', { name: 'Clear filters' }),
      screen.getByRole('link', { name: 'Clear filters' }).getAttribute('href'),
    ]).toEqual([null, '/submissions']);
  });

  it.each([
    ['/', 'No submissions yet.'],
    ['/?problem=3', 'No submissions match these filters.'],
  ])('explains an empty list at %s', async (url, text) => {
    await open({ url });
    // The pager arrives with the data; before that the list only looks empty.
    await screen.findByRole('navigation', { name: 'Pagination' });
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('stays in the contest when the filters are submitted', async () => {
    await open({ url: '/?contest=9', inContest: true });
    const form = screen.getByRole('button', { name: 'Filter' }).closest('form') as HTMLFormElement;
    expect(new FormData(form).get('contest')).toBe('9');
  });

  it.each([
    ['keeps asking while a submission is being judged', Verdict.JUDGING, 1],
    ['stops asking once all are judged', Verdict.AC, 0],
  ])('%s', async (_, verdict, more) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => void vi.useRealTimers());
    list(submission(verdict));
    await open();
    await screen.findByRole('link', { name: '41' });
    const before = api.submission.list.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(api.submission.list.mock.calls.length - before).toBe(more);
  });
});
