// @vitest-environment jsdom
import { ORPCError } from '@orpc/client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UserLevel } from '@yato/contract';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formRecorder, renderPage } from '~/testing/render';
import { css } from '~/ui';
import Admin from './admin';

const api = vi.hoisted(() => ({
  admin: {
    siteSettings: vi.fn(),
    listJudges: vi.fn(),
    listUsers: vi.fn(),
    setJudgeEnabled: vi.fn(),
    deleteJudge: vi.fn(),
    setUserLevel: vi.fn(),
  },
}));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

const judge = (overrides: Record<string, unknown> = {}) => ({
  id: 7,
  name: 'judge-01',
  enabled: true,
  online: true,
  languages: ['cpp', 'py3'],
  lastSeenAt: '2026-12-07T08:00:00.000Z',
  ...overrides,
});

const account = (id: number, level: UserLevel) => ({
  id,
  username: `user${id}`,
  email: `user${id}@example.com`,
  nickname: '',
  level,
  allowedNetworks: [],
  createdAt: '2026-12-01T00:00:00.000Z',
});

/** The signed-in administrator. */
const me = { id: 1, username: 'user1', level: UserLevel.ADMIN };

type ActionData = Record<string, unknown> | undefined;

async function open({
  actionData,
  url,
  action,
  user = me,
}: {
  actionData?: ActionData;
  url?: string;
  action?: never;
  user?: { id: number; username: string; level: UserLevel };
} = {}) {
  await renderPage(() => <Admin {...({ actionData } as ComponentProps<typeof Admin>)} />, {
    root: { user },
    url,
    action,
  });
}

/** The row of the users table, or the judges table, that names `name`. */
const rowOf = (name: string) => {
  const row = screen.getAllByRole('row').find((tr) =>
    within(tr)
      .queryAllByRole('cell')
      .some((td) => td.textContent === name),
  );
  if (!row) throw new Error(`no row for ${name}`);
  return within(row);
};

beforeEach(() => {
  for (const procedure of Object.values(api.admin)) procedure.mockReset();
  api.admin.siteSettings.mockResolvedValue({ ipRestriction: false, introductions: {} });
  api.admin.listJudges.mockResolvedValue([]);
  api.admin.listUsers.mockResolvedValue({ items: [], page: 1, pageSize: 50, total: 0 });
});

describe('admin page layout', () => {
  it('site settings list IP restriction and rate limits as rows', async () => {
    await open({ user: { ...me, level: UserLevel.ROOT } });
    const card = (await screen.findByRole('heading', { name: 'Site settings' })).closest('section') as HTMLElement;
    const rows = within(card).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByRole('switch')).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByRole('button', { name: 'Clear all rate limits' })).toBeTruthy();
  });

  it('the page header has no actions', async () => {
    await open({ user: { ...me, level: UserLevel.ROOT } });
    const header = (await screen.findByRole('heading', { level: 1 })).closest('header') as HTMLElement;
    expect(within(header).queryAllByRole('button')).toEqual([]);
    expect(within(header).queryByRole('switch')).toBeNull();
    expect(header.textContent).not.toContain('Site settings, users and judge machines');
  });

  it('every user row has an Edit button in its action column', async () => {
    api.admin.listUsers.mockResolvedValue({
      items: [account(1, UserLevel.ADMIN), account(2, UserLevel.USER)],
      page: 1,
      pageSize: 50,
      total: 2,
    });
    await open();
    for (const name of ['user1', 'user2']) {
      await screen.findByText(`${name}@example.com`);
      const button = screen.getByRole('button', { name: `Edit ${name}` });
      expect(button.getAttribute('href')).toBe(`/admin/users/${name}`);
      expect(button.className).toBe(css.button({ variant: 'secondary', size: 'sm' }));
    }
  });

  it('Import is the only primary button', async () => {
    api.admin.listJudges.mockResolvedValue([judge()]);
    api.admin.listUsers.mockResolvedValue({ items: [account(2, UserLevel.USER)], page: 1, pageSize: 50, total: 1 });
    await open({ user: { ...me, level: UserLevel.ROOT } });
    await screen.findByText('judge-01');
    await screen.findByText('user2@example.com');
    const primary = [css.button(), css.button({ size: 'sm' })];
    const found = screen
      .getAllByRole('button')
      .filter((button) => primary.includes(button.className))
      .map((button) => button.textContent?.trim());
    expect(found).toEqual(['Import']);
  });
});

describe('admin page, IP restriction', () => {
  it('shows whether the restriction is on', async () => {
    api.admin.siteSettings.mockResolvedValue({ ipRestriction: true, introductions: {} });
    await open();
    await waitFor(() => expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(true));
  });

  it('names the switch "IP restriction" and keeps its visible On or Off out of the accessible name', async () => {
    api.admin.siteSettings.mockResolvedValue({ ipRestriction: true, introductions: {} });
    await open();
    await waitFor(() => expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(true));
    const state = screen.getByText('On');
    expect([
      screen.getByRole('switch', { name: 'IP restriction' }) !== null,
      state.getAttribute('aria-hidden'),
    ]).toEqual([true, 'true']);
  });

  it('asks to turn the restriction on when it is off', async () => {
    let submitted: Record<string, FormDataEntryValue> | undefined;
    const action = async ({ request }: { request: Request }) => {
      submitted = Object.fromEntries(await request.formData());
      return null;
    };
    await open({ action: action as never });
    await userEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(submitted).toEqual({ intent: 'restriction', ipRestriction: 'on' }));
  });
});

describe('admin page, introduction', () => {
  it('AdminIntroduction_WhenLocaleChanges_PreservesDraftsInBothLanguages', async () => {
    api.admin.siteSettings.mockResolvedValue({
      ipRestriction: false,
      introductions: { en: 'Hello', 'zh-TW': '你好' },
    });
    await open();
    const editor = await screen.findByRole('textbox', { name: 'About introduction' });
    await userEvent.clear(editor);
    await userEvent.type(editor, 'Draft');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Introduction language' }), 'zh-TW');
    expect((screen.getByRole('textbox', { name: 'About introduction' }) as HTMLTextAreaElement).value).toBe('你好');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Introduction language' }), 'en');
    expect((screen.getByRole('textbox', { name: 'About introduction' }) as HTMLTextAreaElement).value).toBe('Draft');
  });

  it('AdminIntroduction_OnSave_SubmitsBothLocales', async () => {
    api.admin.siteSettings.mockResolvedValue({
      ipRestriction: false,
      introductions: { en: 'Hello', 'zh-TW': '你好' },
    });
    const { posted, action } = formRecorder();
    await open({ action: action as never });

    await userEvent.click(await screen.findByRole('button', { name: 'Save introduction' }));
    await waitFor(() =>
      expect(posted[0]).toMatchObject({
        intent: 'introduction',
        'introduction-en': 'Hello',
        'introduction-zh-TW': '你好',
      }),
    );
  });
});

describe('admin page, user import', () => {
  const refused = {
    intent: 'import',
    ok: false,
    error: 'Nothing was imported. Fix these lines and import again:',
    problems: [{ line: 2, message: 'the e-mail address is not valid' }],
    text: 'ann, ann@example.com, pw\nbob, bob, pw',
  };

  it('lists the lines a refused import must fix', async () => {
    await open({ actionData: refused });
    expect(screen.getByText('Line 2: the e-mail address is not valid').tagName).toBe('LI');
  });

  it('keeps the lines of a refused import to fix', async () => {
    await open({ actionData: refused });
    expect((screen.getByRole('textbox', { name: 'Or paste the lines' }) as HTMLTextAreaElement).value).toBe(
      refused.text,
    );
  });
});

describe('admin page, judges', () => {
  it('shows the token of a new judge', async () => {
    await open({ actionData: { intent: 'judge', ok: true, message: 'Judge "j" registered.', token: 'tok-123' } });
    expect(screen.getByText('tok-123')).toBeTruthy();
  });

  it.each([
    ['online', judge(), 'Online'],
    ['silent', judge({ online: false }), 'Offline'],
    ['disabled', judge({ enabled: false, online: true }), 'Disabled'],
  ])('labels a judge that is %s as %s', async (_, given, label) => {
    api.admin.listJudges.mockResolvedValue([given]);
    await open();
    await screen.findByText('judge-01');
    expect(rowOf('judge-01').getByText(label)).toBeTruthy();
  });

  it('says when a judge has not reported its languages', async () => {
    api.admin.listJudges.mockResolvedValue([judge({ languages: [] })]);
    await open();
    await screen.findByText('judge-01');
    expect(rowOf('judge-01').getByText('not reported')).toBeTruthy();
  });

  it('disables an enabled judge', async () => {
    api.admin.listJudges.mockResolvedValue([judge()]);
    api.admin.setJudgeEnabled.mockResolvedValue(undefined);
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Disable judge-01' }));
    await waitFor(() => expect(api.admin.setJudgeEnabled.mock.calls[0]?.[0]).toEqual({ id: 7, enabled: false }));
  });

  it('deletes a judge once the administrator confirms', async () => {
    api.admin.listJudges.mockResolvedValue([judge()]);
    api.admin.deleteJudge.mockResolvedValue(undefined);
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete judge-01' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete judge' }));
    await waitFor(() => expect(api.admin.deleteJudge.mock.calls[0]?.[0]).toEqual({ id: 7 }));
  });

  it('shows why a change to a judge failed', async () => {
    api.admin.listJudges.mockResolvedValue([judge()]);
    api.admin.setJudgeEnabled.mockRejectedValue(new ORPCError('NOT_FOUND', { message: 'No such judge' }));
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Disable judge-01' }));
    expect((await screen.findByRole('alert')).textContent).toBe('No such judge.');
  });
});

describe('admin page, users', () => {
  const users = (...items: ReturnType<typeof account>[]) =>
    api.admin.listUsers.mockResolvedValue({ items, page: 1, pageSize: 50, total: items.length });

  it('lets the administrator change the level of a user below them', async () => {
    users(account(2, UserLevel.USER));
    await open();
    expect(await screen.findByRole('combobox', { name: 'Level of user2' })).toBeTruthy();
  });

  it.each([
    ['their own', account(1, UserLevel.ADMIN)],
    ['an equal', account(3, UserLevel.ADMIN)],
  ])('shows %s level without a way to change it', async (_, given) => {
    users(given);
    await open();
    await screen.findByText(given.email);
    expect(screen.queryByRole('combobox', { name: `Level of ${given.username}` })).toBeNull();
  });

  it('offers only the levels below their own', async () => {
    users(account(2, UserLevel.USER));
    await open();
    await userEvent.click(await screen.findByRole('combobox', { name: 'Level of user2' }));
    const offered = within(await screen.findByRole('listbox'))
      .getAllByRole('option')
      .map((option) => option.textContent?.replace('✓', ''));
    expect(offered).toEqual(['Banned', 'Unverified', 'User']);
  });

  it('saves the level chosen for a user', async () => {
    users(account(2, UserLevel.USER));
    api.admin.setUserLevel.mockResolvedValue(undefined);
    await open();
    await userEvent.click(await screen.findByRole('combobox', { name: 'Level of user2' }));
    await userEvent.click(await screen.findByRole('option', { name: /Banned/ }));
    await waitFor(() =>
      expect(api.admin.setUserLevel.mock.calls[0]?.[0]).toEqual({ userId: 2, level: UserLevel.BANNED }),
    );
  });

  it('offers to edit only their own account and those below them', async () => {
    users(
      account(1, UserLevel.ADMIN),
      account(2, UserLevel.USER),
      account(3, UserLevel.ADMIN),
      account(4, UserLevel.ROOT),
    );
    await open();
    await screen.findByText('user4@example.com');
    const editable = screen.getAllByRole('button', { name: /^Edit / }).map((link) => link.getAttribute('aria-label'));
    expect(editable).toEqual(['Edit user1', 'Edit user2']);
  });

  it('searches for the words in the address', async () => {
    await open({ url: '/?q=%20ann%20' });
    await waitFor(() => expect(api.admin.listUsers.mock.calls[0]?.[0]).toMatchObject({ search: 'ann' }));
  });
});

describe('admin page, rate limits', () => {
  it('offers the site owner to clear every rate limit', async () => {
    await open({ user: { ...me, level: UserLevel.ROOT } });
    expect(await screen.findByRole('button', { name: 'Clear all rate limits' })).toBeTruthy();
  });

  it('does not offer it to an administrator', async () => {
    await open();
    await screen.findByRole('heading', { name: 'Administration' });
    expect(screen.queryByRole('button', { name: 'Clear all rate limits' })).toBeNull();
  });
});
