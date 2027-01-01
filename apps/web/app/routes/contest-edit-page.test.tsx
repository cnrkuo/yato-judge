// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ContestStyle, RegisterType, TeamState } from '@yato/contract';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { formRecorder, renderPage } from '~/testing/render';
import { css } from '~/ui';
import * as formCss from '~/ui/form.css';
import ContestEdit from './contest-edit';

vi.mock('~/lib/orpc', async () => {
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  const api = { problem: { find: vi.fn().mockResolvedValue([]) } };
  return { api, orpc: createTanstackQueryUtils(api as never) };
});
// Monaco cannot run in jsdom; the description stays a plain text box.
vi.mock('~/ui/code-editor.client', () => ({ mountCodeEditor: () => Promise.reject(new Error('no editor')) }));

const settings = {
  id: 9,
  title: 'Weekly',
  description: '',
  style: ContestStyle.ICPC,
  startAt: '2026-12-01T01:00:00.000Z',
  endAt: '2026-12-01T04:00:00.000Z',
  registerType: RegisterType.OPEN,
  registerPassword: '',
  freezeSec: 0,
  penaltySec: 1200,
  languages: [],
  submitCooldownSec: null,
  cppReference: false,
  problems: '',
};

const participants = [
  { user: { id: 5, username: 'ann' }, registeredAt: '2026-12-01T00:00:00.000Z', state: TeamState.PENDING },
];

function open({
  actionData,
  action,
}: {
  actionData?: object;
  action?: ReturnType<typeof formRecorder>['action'];
} = {}) {
  const props = { loaderData: { settings, participants }, actionData } as unknown as ComponentProps<typeof ContestEdit>;
  return renderPage(() => <ContestEdit {...props} />, { action });
}

describe('contest editor page', () => {
  it("saves the state chosen in a participant's row", async () => {
    const { posted, action } = formRecorder();
    await open({ action });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'State of ann' }), 'Accepted');
    await userEvent.click(screen.getByRole('button', { name: 'Save the state of ann' }));
    await waitFor(() =>
      expect(posted).toEqual([{ intent: 'participant', username: 'ann', state: String(TeamState.ACCEPTED) }]),
    );
  });

  it('adds a user by username as accepted', async () => {
    const { posted, action } = formRecorder();
    await open({ action });
    await userEvent.type(screen.getByLabelText('Add a user by username'), 'newbie');
    await userEvent.click(screen.getByRole('button', { name: 'Add as accepted' }));
    await waitFor(() =>
      expect(posted).toEqual([{ intent: 'participant', username: 'newbie', state: String(TeamState.ACCEPTED) }]),
    );
  });

  it.each([
    ['settings', 'Save contest'],
    ['participant', 'Add as accepted'],
  ])('shows the outcome of a %s change in its own card', async (intent, button) => {
    await open({ actionData: { intent, ok: false, error: 'Refused' } });
    const card = screen.getByRole('button', { name: button }).closest('section');
    expect(screen.getAllByRole('alert').map((alert) => alert.closest('section'))).toEqual([card]);
  });

  it("makes the participants' state select and Save small", async () => {
    await open();
    expect(screen.getByRole('combobox', { name: 'State of ann' }).className).toContain(css.selectSm);
    expect(screen.getByRole('button', { name: 'Save the state of ann' }).className).toBe(
      css.button({ variant: 'secondary', size: 'sm' }),
    );
  });

  it('labels the slot select', async () => {
    await open();
    const slot = screen.getByRole('combobox', { name: 'Slot to add the problem to' });
    expect(slot.closest('label')?.textContent).toContain('Slot');
  });

  it('keeps Save in a sticky footer of the settings form', async () => {
    await open();
    const save = screen.getByRole('button', { name: 'Save contest' });
    expect(save.parentElement?.className).toBe(formCss.footerSticky);
    expect(save.className).toBe(css.button({ variant: 'primary' }));
  });

  it('links back to the contest', async () => {
    await open();
    expect(screen.getByRole('link', { name: 'View contest' }).getAttribute('href')).toBe('/contests/9');
  });
});
