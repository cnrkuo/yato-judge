// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Session } from '@yato/contract';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { formRecorder, renderPage } from '~/testing/render';
import { SessionsCard } from './sessions-card';

const lab: Session = {
  id: '0b0f7c1e-6f0a-4a57-9b61-0f3f5d1c2a01',
  current: true,
  active: true,
  browser: 'Firefox',
  system: 'Windows',
  address: '192.168.222.14',
  createdAt: '2026-12-22T01:10:00Z',
  lastActiveAt: '2026-12-22T01:30:00Z',
};
const phone: Session = {
  id: '0b0f7c1e-6f0a-4a57-9b61-0f3f5d1c2a02',
  current: false,
  active: false,
  browser: 'Chrome',
  system: 'Android',
  address: '203.0.113.7',
  createdAt: '2026-12-03T13:44:00Z',
  lastActiveAt: '2026-12-20T10:02:00Z',
};
/** Opened before the site began recording where sessions are used. */
const old: Session = {
  id: '0b0f7c1e-6f0a-4a57-9b61-0f3f5d1c2a03',
  current: false,
  active: false,
  browser: null,
  system: null,
  address: null,
  createdAt: '2026-12-01T00:00:00Z',
  lastActiveAt: null,
};

const open = (props: ComponentProps<typeof SessionsCard>, action?: ReturnType<typeof formRecorder>['action']) =>
  renderPage(() => <SessionsCard {...props} />, { action });

const row = () => screen.getByRole('listitem').textContent;

describe('sessions card row', () => {
  it('names a session by its browser, system and address', async () => {
    await open({ sessions: [lab] });
    expect(row()).toContain('Firefox on Windows · 192.168.222.14');
  });

  it.each([
    ['only the browser when the system is unknown', { ...old, browser: 'Firefox' }, 'Firefox'],
    ['an unknown browser on a known system', { ...old, system: 'Windows' }, 'Unknown browser on Windows'],
    ['an unknown browser alone when nothing was recorded', old, 'Unknown browser'],
  ])('shows %s', async (_, session, name) => {
    await open({ sessions: [session] });
    expect(screen.getByText(name)).toBeTruthy();
  });

  it('marks only the session in use', async () => {
    await open({ sessions: [lab, phone] });
    expect(screen.getAllByRole('listitem').map((item) => within(item).queryByText('This session') !== null)).toEqual([
      true,
      false,
    ]);
  });

  it('says a session used just now is active', async () => {
    await open({ sessions: [lab] });
    expect(row()).toContain('Signed in 12/22/2026, 09:10 · Active now');
  });

  it('says when an idle session was last used', async () => {
    await open({ sessions: [phone] });
    expect(row()).toContain('Signed in 12/03/2026, 21:44 · Last active 12/20/2026, 18:02');
  });

  it('says nothing about the activity of a session that has none recorded', async () => {
    await open({ sessions: [old] });
    expect(row()).toMatch(/Signed in 12\/01\/2026, 08:00 *Sign out$/);
  });
});

describe('sessions card', () => {
  it('ends the session whose button was pressed', async () => {
    const { posted, action } = formRecorder();
    await open({ sessions: [lab, phone, old] }, action);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out Chrome on Android · 203.0.113.7' }));
    await waitFor(() => expect(posted).toEqual([{ intent: 'end-session', id: phone.id }]));
  });

  it('tells the buttons of sessions with the same name apart by when they were signed in', async () => {
    await open({ sessions: [lab, { ...lab, id: phone.id, current: false, createdAt: phone.createdAt }] });
    const button = screen.getByRole('button', {
      name: 'Sign out Firefox on Windows · 192.168.222.14',
      description: 'Signed in 12/03/2026, 21:44 · Active now',
    });
    expect(screen.getAllByRole('listitem')[1]?.contains(button)).toBe(true);
  });

  it('logs out the ordinary way from the session in use', async () => {
    await open({ sessions: [lab, phone] });
    const button = screen.getByRole('button', { name: 'Sign out Firefox on Windows · 192.168.222.14' });
    expect(button.closest('form')?.getAttribute('action')).toBe('/logout');
  });

  it('asks before signing out everywhere', async () => {
    const { posted, action } = formRecorder();
    await open({ sessions: [lab, phone] }, action);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
    expect(await screen.findByRole('alertdialog', { name: 'Sign out everywhere?' })).toBeTruthy();
    expect(posted).toEqual([]);
  });

  it('signs out everywhere once confirmed', async () => {
    const { posted, action } = formRecorder();
    await open({ sessions: [lab, phone] }, action);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign out everywhere' }));
    await waitFor(() => expect(posted).toEqual([{ intent: 'end-all-sessions' }]));
  });
});
