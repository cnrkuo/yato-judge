// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from '../classes';
import { Dialog, dialogFocus, NavMenu, Popover, UserMenu } from './popover';

/** What a browser without script gets: the server's markup, never hydrated. */
function serverRender(element: Parameters<typeof renderToString>[0]) {
  const container = document.createElement('div');
  container.innerHTML = renderToString(element);
  return container;
}

describe('Popover', () => {
  it('the trigger targets its panel, so it opens without script', () => {
    const html = serverRender(
      <Popover id="things" trigger="Things">
        <a href="/thing">Thing</a>
      </Popover>,
    );
    const trigger = within(html).getByRole('button', { name: 'Things' });
    const panel = html.querySelector('#things');
    expect([trigger.getAttribute('popovertarget'), panel?.getAttribute('popover'), panel?.textContent]).toEqual([
      'things',
      'auto',
      'Thing',
    ]);
  });

  it('closes once a link in it is followed, as the page stays when script runs', () => {
    render(
      <Popover id="things" trigger="Things">
        <a href="#thing">Thing</a>
        <span>Not a link</span>
      </Popover>,
    );
    const panel = document.getElementById('things') as HTMLElement;
    // jsdom has the popover style but not its methods.
    const hide = vi.fn();
    panel.hidePopover = hide;
    fireEvent.click(within(panel).getByText('Not a link'));
    const beforeLink = hide.mock.calls.length;
    fireEvent.click(within(panel).getByText('Thing'));
    expect([beforeLink, hide.mock.calls.length]).toEqual([0, 1]);
  });
});

describe('UserMenu', () => {
  it('the user menu offers profile, settings and log out', async () => {
    await renderPage(() => <UserMenu user={{ username: 'alice' }} />);
    // The panel is closed (jsdom applies the browser's popover style), so its entries are hidden until it opens.
    const logOut = screen.getByRole('button', { name: 'Log out', hidden: true }).closest('form');
    expect({
      profile: screen.getByRole('link', { name: 'Profile', hidden: true }).getAttribute('href'),
      settings: screen.getByRole('link', { name: 'Settings', hidden: true }).getAttribute('href'),
      logOut: [logOut?.getAttribute('method'), logOut?.getAttribute('action')],
    }).toEqual({ profile: '/users/alice', settings: '/settings', logOut: ['post', '/logout'] });
  });

  it('a long username is truncated and kept in the title', async () => {
    const username = 'a_student_whose_username_runs_on_for_sixty_characters_in_all';
    expect(username).toHaveLength(60);
    await renderPage(() => <UserMenu user={{ username }} />);
    const label = screen.getByTitle(username);
    expect({
      inTrigger: label.closest('button')?.getAttribute('popovertarget'),
      truncates: label.className.split(/\s+/).includes(css.truncate),
    }).toEqual({ inTrigger: 'user-menu', truncates: true });
  });
});

describe('NavMenu', () => {
  const links = <a href="/problems">Problems</a>;

  it("a phone's Menu holds the nav links and the account entries, and opens without script", async () => {
    await renderPage(() => <NavMenu user={{ username: 'alice' }}>{links}</NavMenu>);
    const trigger = screen.getByRole('button', { name: 'Menu' });
    const panel = document.getElementById(trigger.getAttribute('popovertarget') ?? '');
    const names = [...(panel?.querySelectorAll('a, button') ?? [])].map((entry) => entry.textContent);
    expect({ popover: panel?.getAttribute('popover'), names }).toEqual({
      popover: 'auto',
      names: ['Problems', 'Profile', 'Settings', 'Log out'],
    });
  });

  it("a guest's Menu offers Log in and Register", async () => {
    await renderPage(() => <NavMenu user={null}>{links}</NavMenu>);
    const panel = document.getElementById(
      screen.getByRole('button', { name: 'Menu' }).getAttribute('popovertarget') ?? '',
    );
    expect(
      within(panel ?? document.createElement('div'))
        .getAllByRole('link', { hidden: true })
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Problems', '/problems'],
      ['Log in', '/login'],
      ['Register', '/register'],
    ]);
  });
});

describe('Dialog', () => {
  it('the dialog trigger targets the dialog, which carries its title', () => {
    const html = serverRender(
      <Dialog id="new-thing" trigger="New thing" title="Create a thing">
        <button type="submit">Create</button>
      </Dialog>,
    );
    const trigger = within(html).getByRole('button', { name: 'New thing' });
    const panel = html.querySelector('#new-thing');
    const title = html.querySelector(`#${panel?.getAttribute('aria-labelledby')}`);
    expect([trigger.getAttribute('popovertarget'), panel?.getAttribute('popover'), title?.textContent]).toEqual([
      'new-thing',
      'auto',
      'Create a thing',
    ]);
  });

  it('has a close button that works without script, and is not placed under the header', () => {
    const html = serverRender(
      <Dialog id="new-thing" trigger="New thing" title="Create a thing">
        body
      </Dialog>,
    );
    const close = within(html.querySelector('#new-thing') as HTMLElement).getByRole('button', { name: 'Close' });
    expect([
      close.getAttribute('popovertarget'),
      close.getAttribute('popovertargetaction'),
      html.querySelector('#new-thing')?.className.includes('oj-popover'),
    ]).toEqual(['new-thing', 'hide', false]);
  });
});

describe('Dialog focus', () => {
  const dialog = (
    <Dialog id="new-thing" trigger="New thing" title="Create a thing">
      body
    </Dialog>
  );

  it('the panel is the autofocus target in the server markup, so opening it without script moves focus in', () => {
    const panel = serverRender(dialog).querySelector('#new-thing');
    expect([panel?.hasAttribute('autofocus'), panel?.getAttribute('tabindex')]).toEqual([true, '-1']);
  });

  it('the panel keeps the autofocus attribute after a client render, where React only calls focus()', () => {
    render(dialog);
    const panel = document.getElementById('new-thing');
    expect([panel?.hasAttribute('autofocus'), panel?.getAttribute('tabindex')]).toEqual([true, '-1']);
  });

  describe('with a field of its own to focus', () => {
    const withField = (
      <Dialog id="new-thing" trigger="New thing" title="Create a thing">
        <form>
          <input name="title" aria-label="Title" {...dialogFocus} />
        </form>
      </Dialog>
    );
    const state = (root: ParentNode) => [
      root.querySelector('#new-thing')?.hasAttribute('autofocus'),
      root.querySelector('[name=title]')?.hasAttribute('autofocus'),
    ];

    it('the field, not the panel, is the autofocus target in the server markup', () => {
      expect(state(serverRender(withField))).toEqual([false, true]);
    });

    it('the field keeps the autofocus attribute after a client render', () => {
      render(withField);
      expect(state(document)).toEqual([false, true]);
    });
  });

  it('is centred by explicit inset and auto margins, as the reset zeroes margins', () => {
    const css = readFileSync(join(import.meta.dirname, '../../styles/app.css'), 'utf8');
    const rule = /\.oj-dialog-panel\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect([/inset:\s*0\s*;/.test(rule), /margin:\s*auto\s*;/.test(rule)]).toEqual([true, true]);
  });
});
