// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from '~/ui';
import * as formCss from '~/ui/form.css';
import { BoardForm } from './board-form';

// Monaco cannot run in jsdom; the announcement stays a plain text box.
vi.mock('~/ui/code-editor.client', () => ({ mountCodeEditor: () => Promise.reject(new Error('no editor')) }));

const values = {
  title: 'Class',
  announce: '',
  startAt: '2026-12-01T01:00:00.000Z',
  endAt: '2026-12-01T04:00:00.000Z',
  allowJoin: true,
  users: '',
  problems: '',
};

describe('BoardForm', () => {
  it('keeps Save, primary, in a sticky footer inside the form', async () => {
    await renderPage(() => <BoardForm values={values} submitLabel="Save scoreboard" />);
    const save = screen.getByRole('button', { name: 'Save scoreboard' });
    expect(save.parentElement?.className).toBe(formCss.footerSticky);
    expect(save.parentElement?.parentElement).toBe(save.closest('form'));
    expect(save.className).toBe(css.button({ variant: 'primary' }));
  });
});
