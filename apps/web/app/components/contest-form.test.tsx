// @vitest-environment jsdom

import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessLevel, ContestStyle, LANGUAGE_FAMILIES, RegisterType } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from '~/ui';
import * as formCss from '~/ui/form.css';
import { ContestForm, type ContestFormValues } from './contest-form';

const api = vi.hoisted(() => ({ problem: { find: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});
// Monaco cannot run in jsdom; the description stays a plain text box.
vi.mock('~/ui/code-editor.client', () => ({ mountCodeEditor: () => Promise.reject(new Error('no editor')) }));

const values = (overrides: Partial<ContestFormValues> = {}): ContestFormValues => ({
  title: 'Weekly',
  description: '',
  style: ContestStyle.ICPC,
  startAt: '2026-12-01T01:00:00.000Z',
  endAt: '2026-12-01T04:00:00.000Z',
  registerType: RegisterType.OPEN,
  registerPassword: '',
  freezeSec: 3600,
  penaltySec: 1200,
  languages: [],
  submitCooldownSec: null,
  cppReference: false,
  problems: 'A 12',
  ...overrides,
});

const form = (overrides: Partial<ContestFormValues> = {}) =>
  renderPage(() => <ContestForm values={values(overrides)} submitLabel="Save" />);

const checked = () =>
  screen
    .getAllByRole('checkbox')
    .filter((box) => (box as HTMLInputElement).checked)
    .map((box) => (box as HTMLInputElement).value);

beforeEach(() => {
  api.problem.find.mockReset().mockResolvedValue([]);
});

describe('ContestForm', () => {
  it('keeps Save, primary, in a sticky footer inside the form', async () => {
    await form();
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save.parentElement?.className).toBe(formCss.footerSticky);
    expect(save.parentElement?.parentElement).toBe(save.closest('form'));
    expect(save.className).toBe(css.button({ variant: 'primary' }));
  });

  it('checks every language for a contest that allows any', async () => {
    await form({ languages: [] });
    expect(checked()).toHaveLength(LANGUAGE_FAMILIES.length);
  });

  it('checks only the languages a contest allows', async () => {
    await form({ languages: ['c', 'python'] });
    expect(checked()).toEqual(['c', 'python']);
  });

  it('ContestForm_LanguageLimits_OffersOneCheckboxPerLanguage', async () => {
    await form();
    const group = screen.getByRole('group', { name: /Allowed languages/ });
    expect(
      within(group)
        .getAllByRole('checkbox')
        .map((box) => box.closest('label')?.textContent),
    ).toEqual(['C++', 'C', 'Java', 'Python']);
  });

  it.each([true, false])('shows whether the contest allows the C++ reference: %s', async (cppReference) => {
    await form({ cppReference });
    const box = screen.getByRole('checkbox', { name: /^Allow the C\+\+ reference/ }) as HTMLInputElement;
    expect([box.name, box.checked]).toEqual(['cppReference', cppReference]);
  });

  it('writes a problem picked in the search into the problems box, in the chosen slot', async () => {
    api.problem.find.mockResolvedValue([
      { id: 30, title: 'Paths', contentAccess: AccessLevel.OPEN, tags: [], shared: 0 },
    ]);
    await form();
    await userEvent.type(screen.getByRole('combobox', { name: 'Find a problem to add' }), 'paths');
    await userEvent.click(await screen.findByRole('option', { name: /Paths/ }));
    expect((screen.getByRole('textbox', { name: 'Problems, one per line' }) as HTMLTextAreaElement).value).toBe(
      'A 12\nB 30',
    );
  });

  it('shows times in minutes where the form asks for minutes', async () => {
    await form({ penaltySec: 1200, freezeSec: 3600 });
    expect([
      (screen.getByRole('spinbutton', { name: /Penalty per rejected attempt/ }) as HTMLInputElement).value,
      (screen.getByRole('spinbutton', { name: /Scoreboard freeze/ }) as HTMLInputElement).value,
    ]).toEqual(['20', '60']);
  });
});
