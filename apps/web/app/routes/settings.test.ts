// @vitest-environment jsdom
import { ORPCError } from '@orpc/client';
import { createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeCookie } from '~/lib/locale.server';
import { renderPage } from '~/testing/render';
import Settings, { action, loader } from './settings';

const api = vi.hoisted(() => ({
  auth: { me: vi.fn(), listSessions: vi.fn(), endSession: vi.fn(), endAllSessions: vi.fn() },
  user: { get: vi.fn(), changePassword: vi.fn(), updateProfile: vi.fn() },
}));
vi.mock('~/lib/orpc', () => ({ api }));
vi.mock('~/ui/code-editor.client', () => ({ mountCodeEditor: () => Promise.reject(new Error('no editor')) }));

const save = (fields: Record<string, string>) =>
  action({
    request: new Request('http://judge.test/settings', { method: 'POST', body: new URLSearchParams(fields) }),
  } as Parameters<typeof action>[0]);

beforeEach(() => {
  for (const procedure of [...Object.values(api.auth), ...Object.values(api.user)]) {
    procedure.mockReset().mockResolvedValue({ ok: true });
  }
});

describe('settings loader', () => {
  it('sends guests to log in first', async () => {
    api.auth.me.mockResolvedValue(null);
    const thrown = (await loader({ request: new Request('http://judge.test/settings') } as Parameters<
      typeof loader
    >[0]).catch((error: unknown) => error)) as Response;
    expect(thrown.headers.get('Location')).toBe('/login?next=/settings');
  });
});

describe('settings loader, logged in', () => {
  it("loads the viewer's own profile", async () => {
    api.auth.me.mockResolvedValue({ username: 'alice' });
    api.user.get.mockResolvedValue({ username: 'alice', nickname: 'Ali' });
    const { profile } = await loader({ request: new Request('http://judge.test/settings') } as Parameters<
      typeof loader
    >[0]);
    expect([api.user.get.mock.calls[0]?.[0], profile.nickname]).toEqual([{ username: 'alice' }, 'Ali']);
  });

  it('lists where the viewer is signed in', async () => {
    const listed = [{ id: '0b0f7c1e-6f0a-4a57-9b61-0f3f5d1c2a01', current: true }];
    api.auth.me.mockResolvedValue({ username: 'alice' });
    api.auth.listSessions.mockResolvedValue(listed);
    const { sessions } = await loader({ request: new Request('http://judge.test/settings') } as Parameters<
      typeof loader
    >[0]);
    expect(sessions).toEqual(listed);
  });
});

describe('settings action', () => {
  it('refuses new passwords that do not match, without asking the API', async () => {
    const result = await save({ intent: 'password', oldPassword: 'old', newPassword: 'one', repeat: 'two' });
    expect([result, api.user.changePassword.mock.calls.length]).toEqual([
      { intent: 'password', ok: false, error: 'The two new passwords do not match' },
      0,
    ]);
  });

  it('changes the password when the new one is repeated', async () => {
    await save({ intent: 'password', oldPassword: 'old', newPassword: 'new', repeat: 'new' });
    expect(api.user.changePassword.mock.calls[0]?.[0]).toEqual({ oldPassword: 'old', newPassword: 'new' });
  });

  it('says why the password could not be changed', async () => {
    api.user.changePassword.mockRejectedValue(new ORPCError('FORBIDDEN', { message: 'Wrong current password' }));
    const result = await save({ intent: 'password', oldPassword: 'guess', newPassword: 'new', repeat: 'new' });
    expect(result).toMatchObject({ intent: 'password', ok: false, error: 'Wrong current password' });
  });

  it('saves the language and theme, and reloads the page in them', async () => {
    api.user.updateProfile.mockResolvedValue({ locale: 'zh-TW', theme: 'light' });
    const response = (await save({ intent: 'preferences', locale: 'zh-TW', theme: 'light' })) as Response;
    expect(api.user.updateProfile.mock.calls[0]?.[0]).toEqual({ locale: 'zh-TW', theme: 'light' });
    expect([response.headers.get('Location'), response.headers.get('Set-Cookie')]).toEqual([
      '/settings?saved=preferences',
      localeCookie('zh-TW'),
    ]);
  });

  it('saves the profile with blank fields cleared and the rest trimmed', async () => {
    await save({ intent: 'profile', nickname: '  Ali  ', introduction: '   ', avatarUrl: '' });
    expect(api.user.updateProfile.mock.calls[0]?.[0]).toEqual({
      nickname: 'Ali',
      introduction: null,
      avatarUrl: null,
    });
  });

  it('refuses an intent it does not know, and leaves the profile alone', async () => {
    const refused = (await save({ intent: 'unheard-of' }).catch((thrown: unknown) => thrown)) as Response;
    expect([refused.status, api.user.updateProfile.mock.calls]).toEqual([400, []]);
  });

  it('ends the session it is given and says so', async () => {
    const id = '0b0f7c1e-6f0a-4a57-9b61-0f3f5d1c2a02';
    const result = await save({ intent: 'end-session', id });
    expect(api.auth.endSession.mock.calls[0]?.[0]).toEqual({ id });
    expect(result).toMatchObject({ intent: 'sessions', ok: true, message: 'Session signed out.' });
  });

  it('goes home with the session dropped after signing out everywhere', async () => {
    const response = (await save({ intent: 'end-all-sessions' })) as Response;
    expect(api.auth.endAllSessions).toHaveBeenCalledOnce();
    expect([response.headers.get('Location'), response.headers.get('Set-Cookie')]).toEqual([
      '/',
      expect.stringContaining('yato_session=; Max-Age=0'),
    ]);
  });

  it('forgets the language of the account after signing out everywhere', async () => {
    const response = (await save({ intent: 'end-all-sessions' })) as Response;
    expect(response.headers.get('Set-Cookie')).toContain(localeCookie('auto'));
  });

  it('loads home as a new document after signing out everywhere', async () => {
    const response = (await save({ intent: 'end-all-sessions' })) as Response;
    expect(response.headers.has('X-Remix-Reload-Document')).toBe(true);
  });

  it('keeps the viewer signed in when the API refuses to sign out everywhere', async () => {
    api.auth.endAllSessions.mockRejectedValue(new ORPCError('SERVICE_UNAVAILABLE', { message: 'Try again later' }));
    // A plain result, not a response: there is nothing to carry a cookie.
    const result = await save({ intent: 'end-all-sessions' });
    expect(result).not.toBeInstanceOf(Response);
    expect(result).toMatchObject({ intent: 'sessions', ok: false, error: 'Try again later' });
  });
});

describe('settings page', () => {
  /** The page with a signed-in member, `loaderData` overridden per test. */
  const page = (loaderData: Record<string, unknown> = {}, actionData?: Record<string, unknown>) =>
    renderPage(() =>
      createElement(Settings, {
        loaderData: {
          me: { email: 'ada@example.com', locale: 'auto', theme: 'auto' },
          saved: false,
          profile: { username: 'ada', nickname: null, avatarUrl: null, introduction: null },
          sessions: [],
          ...loaderData,
        },
        actionData,
      } as never),
    );

  it('offers Automatic, Light and Dark beside the language', async () => {
    await page();
    const select = document.querySelector('select[name=theme]') as HTMLSelectElement;
    expect([...select.options].map((option) => [option.value, option.textContent])).toEqual([
      ['auto', "Automatic (your device's setting)"],
      ['light', 'Light'],
      ['dark', 'Dark'],
    ]);
  });

  it('confirms saved preferences and does not echo a Gravatar address', async () => {
    await page(
      {
        saved: true,
        profile: {
          username: 'ada',
          nickname: 'Ada',
          avatarUrl: 'https://www.gravatar.com/avatar/abc?d=identicon&s=200',
          introduction: 'Hello',
        },
      },
      { intent: 'preferences', ok: true, message: 'Preferences saved.' },
    );
    expect((document.querySelector('[name=avatarUrl]') as HTMLInputElement).value).toBe('');
    expect((document.querySelector('[name=nickname]') as HTMLInputElement).value).toBe('Ada');
    expect(document.body.textContent).toContain('Preferences saved.');
  });
});
