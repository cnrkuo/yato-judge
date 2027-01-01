// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Menu } from './menu';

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
});
