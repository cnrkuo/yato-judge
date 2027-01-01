// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { color } from '~/styles/tokens';
import { rulesOf } from '~/testing/styles';
import { Menu, MenuItem } from './menu';

afterEach(cleanup);

describe('Menu', () => {
  const heightOf = (name: string) => getComputedStyle(screen.getByRole('button', { name })).height;

  it('has a trigger as tall as an md control, or an sm one when asked', () => {
    render(
      <>
        <Menu label="Default">x</Menu>
        <Menu label="Small" size="sm">
          x
        </Menu>
      </>,
    );
    expect([heightOf('Default'), heightOf('Small')]).toEqual(['36px', '30px']);
  });

  it('writes an entry that deletes something in red, highlighted or not', () => {
    render(
      <Menu label="Row" defaultOpen>
        <MenuItem onSelect={() => {}} danger>
          Delete
        </MenuItem>
      </Menu>,
    );
    const rules = rulesOf(screen.getByRole('menuitem', { name: 'Delete' }).className);
    /** The colour that the last of the rules for a state sets. */
    const colourWhen = (highlighted: boolean) =>
      rules
        .filter(({ selector }) => selector.includes('[data-highlighted]') === highlighted)
        .flatMap(({ style }) => style.color || [])
        .at(-1);
    expect([colourWhen(false), colourWhen(true)]).toEqual([color.danger, color.danger]);
  });
});
