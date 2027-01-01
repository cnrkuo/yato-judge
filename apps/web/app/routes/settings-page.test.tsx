// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from '~/ui';
import * as formCss from '~/ui/form.css';
import Settings from './settings';

// Monaco cannot run in jsdom; the introduction stays a plain text box.
vi.mock('~/ui/code-editor.client', () => ({ mountCodeEditor: () => Promise.reject(new Error('no editor')) }));

const open = (avatarUrl: string | null, actionData?: object) => {
  const props = {
    loaderData: {
      me: { email: 'alice@example.com' },
      profile: { username: 'alice', nickname: null, introduction: null, avatarUrl },
      sessions: [],
    },
    actionData,
  } as unknown as ComponentProps<typeof Settings>;
  return renderPage(() => <Settings {...props} />);
};

describe('settings page', () => {
  it.each([
    ['their own picture', 'https://example.com/me.png', 'https://example.com/me.png'],
    ['the substituted Gravatar', 'https://www.gravatar.com/avatar/abc123', ''],
  ])('fills the avatar field for %s', async (_, avatarUrl, value) => {
    await open(avatarUrl);
    expect((screen.getByRole('textbox', { name: /^Avatar URL/ }) as HTMLInputElement).value).toBe(value);
  });

  it.each([
    ['profile', 'Save profile'],
    ['password', 'Change password'],
  ])('shows the outcome of the %s form inside that form', async (intent, button) => {
    await open(null, { intent, ok: false, error: 'Refused' });
    expect(screen.getByRole('alert').closest('form')).toBe(
      screen.getByRole('button', { name: button }).closest('form'),
    );
  });

  it('shows the outcome of ending sessions in the Sessions card', async () => {
    await open(null, { intent: 'sessions', ok: false, error: 'Refused' });
    expect(screen.getByRole('alert').closest('section')).toBe(
      screen.getByRole('button', { name: 'Sign out everywhere' }).closest('section'),
    );
  });

  it('each of the three forms ends in a secondary submit in its footer', async () => {
    await open(null);
    const forms = Array.from(document.querySelectorAll('form'));
    expect(forms).toHaveLength(3);
    for (const form of forms) {
      const buttons = within(form)
        .getAllByRole('button')
        .filter((b) => b.getAttribute('type') !== 'button');
      const submit = buttons.at(-1) as HTMLElement;
      expect(submit.className).toBe(css.button({ variant: 'secondary' }));
      expect(submit.parentElement?.className).toBe(formCss.footer);
      expect(submit.parentElement?.parentElement?.lastElementChild).toBe(submit.parentElement);
    }
  });
});
