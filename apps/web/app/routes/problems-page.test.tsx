// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AccessLevel, UserLevel } from '@yato/contract';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formRecorder, renderPage } from '~/testing/render';
import { css } from '~/ui';
import Problems from './problems';

const api = vi.hoisted(() => ({ problem: { list: vi.fn(), tags: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

const problem = (overrides: Record<string, unknown> = {}) => ({
  id: 3,
  title: 'Sum',
  contentAccess: AccessLevel.OPEN,
  acceptedUsers: 1,
  accepted: 1,
  submissions: 3,
  myVerdict: null,
  tags: [] as string[],
  ...overrides,
});

const list = (...items: ReturnType<typeof problem>[]) =>
  api.problem.list.mockResolvedValue({ items, page: 1, pageSize: 50, total: items.length });

const open = ({
  url = '/',
  level = UserLevel.USER,
  action,
}: {
  url?: string;
  level?: UserLevel;
  action?: ReturnType<typeof formRecorder>['action'];
} = {}) =>
  renderPage(() => <Problems {...({} as ComponentProps<typeof Problems>)} />, {
    url,
    root: { user: { id: 1, username: 'alice', level } },
    action,
  });

const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

beforeEach(() => {
  api.problem.list.mockReset();
  api.problem.tags.mockReset().mockResolvedValue([]);
  list(problem());
});

describe('problem list page', () => {
  it.each([
    ['a problem with submissions', problem(), '33.3%'],
    ['a problem nobody has tried', problem({ accepted: 0, submissions: 0 }), '—'],
  ])('shows the acceptance rate of %s as %s', async (_, given, rate) => {
    list(given);
    await open();
    const row = (await screen.findByRole('link', { name: 'Sum' })).closest('tr') as HTMLElement;
    expect(within(row).getAllByRole('cell')[3]?.textContent).toBe(rate);
  });

  it('marks only the hidden problems', async () => {
    list(problem(), problem({ id: 4, title: 'Paths', contentAccess: AccessLevel.HIDDEN }));
    await open();
    await screen.findByRole('link', { name: 'Paths' });
    expect(screen.getByText('hidden').closest('tr')?.textContent).toContain('Paths');
  });

  it.each([
    ['/', 'No problems have been published yet.'],
    ['/?q=zzz', 'No problems match your search.'],
  ])('explains an empty list at %s', async (url, text) => {
    list();
    await open({ url });
    // The pager arrives with the data; before that the list only looks empty.
    await screen.findByRole('navigation', { name: 'Pagination' });
    expect(screen.getByText(text)).toBeTruthy();
  });

  it.each([
    ['administrators', UserLevel.ADMIN, true],
    ['other users', UserLevel.USER, false],
  ])('offers %s to create a problem: %s', async (_, level, offered) => {
    await open({ level });
    expect(screen.queryByRole('button', { name: 'Create problem', hidden: true }) !== null).toBe(offered);
  });
});

describe('problem list page header actions', () => {
  const header = () => screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement;

  it('offers Import package and New problem as header actions', async () => {
    await open({ level: UserLevel.ADMIN });
    const actions = within(header());
    const create = actions.getByRole('button', { name: 'New problem' });
    expect(create.className).toBe(css.button());
    const importPackage = actions.getByRole('button', { name: 'Import package' });
    expect(importPackage.getAttribute('href')).toBe('/problems/import');
    expect(importPackage.className).toBe(css.button({ variant: 'secondary' }));
  });

  it('offers neither to other users', async () => {
    await open();
    expect(within(header()).queryAllByRole('button')).toEqual([]);
  });

  it('New problem opens a dialog whose form posts the title as before', async () => {
    const { posted, action } = formRecorder();
    await open({ level: UserLevel.ADMIN, action });
    const dialog = screen.getByRole('dialog', { hidden: true });
    const title = within(dialog).getByRole('textbox', { name: 'New problem title', hidden: true });
    expect(title.getAttribute('name')).toBe('title');
    expect(title.getAttribute('maxlength')).toBe('200');
    expect(title.closest('form')?.getAttribute('method')).toBe('post');
    // A closed popover is not displayed in jsdom, so user-event will not type into it.
    fireEvent.change(title, { target: { value: 'Sum' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create problem', hidden: true }));
    await waitFor(() => expect(posted).toEqual([{ title: 'Sum' }]));
  });

  it('has no inline create card', async () => {
    await open({ level: UserLevel.ADMIN });
    const titles = screen.getAllByRole('textbox', { name: 'New problem title', hidden: true });
    expect(titles).toHaveLength(1);
    expect(titles[0]?.closest('[role=dialog]')).not.toBeNull();
  });
});

describe('problem list page tags', () => {
  const admin = (url = '/') => open({ url, level: UserLevel.ADMIN });

  it('keeps tags and their filter from everyone else', async () => {
    list(problem({ tags: ['graph'] }));
    await open({ url: '/?tag=dp' });
    await screen.findByRole('link', { name: 'Sum' });
    expect({
      shown: screen.queryAllByText(/graph|dp/).length,
      filter: screen.queryByRole('combobox', { name: 'Filter by tag' }),
      asked: api.problem.tags.mock.calls.length,
    }).toEqual({ shown: 0, filter: null, asked: 0 });
  });

  it('narrows the filter by a tag of a row, from the first page', async () => {
    list(problem({ tags: ['graph'] }));
    await admin('/?tag=dp&page=4');
    await screen.findByRole('link', { name: 'graph' });
    expect(href('graph')).toBe('/?tag=dp&tag=graph');
  });

  it('removes one tag of the filter, keeping the others', async () => {
    await admin('/?tag=dp&tag=graph');
    expect(href('Remove the tag filter dp')).toBe('/?tag=graph');
  });

  it('offers only the tags not yet in the filter', async () => {
    api.problem.tags.mockResolvedValue([
      { tag: 'dp', problems: 2 },
      { tag: 'graph', problems: 5 },
    ]);
    await admin('/?tag=dp');
    await screen.findByRole('option', { name: 'graph (5)' });
    const offered = within(screen.getByRole('combobox', { name: 'Filter by tag' }))
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(offered).toEqual(['Add tag…', 'graph (5)']);
  });
});
