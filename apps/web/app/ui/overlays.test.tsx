// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Confirm, Menu } from './overlays';

afterEach(cleanup);

const renderConfirm = (onConfirm: () => void) =>
  render(
    <Confirm
      trigger={<button type="button">Delete</button>}
      title="Delete it?"
      confirmLabel="Delete for good"
      onConfirm={onConfirm}>
      This cannot be undone.
    </Confirm>,
  );

describe('Confirm', () => {
  it('acts only after the user agrees', async () => {
    const onConfirm = vi.fn();
    renderConfirm(onConfirm);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const asked = onConfirm.mock.calls.length;
    await userEvent.click(await screen.findByRole('button', { name: 'Delete for good' }));
    expect([asked, onConfirm.mock.calls.length]).toEqual([0, 1]);
  });

  it('does nothing when the user cancels', async () => {
    const onConfirm = vi.fn();
    renderConfirm(onConfirm);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('Menu', () => {
  const heightOf = (name: string) =>
    screen
      .getByRole('button', { name })
      .className.split(/\s+/)
      .filter((token) => token.startsWith('h-['));

  it('has a trigger as tall as an md control, or an sm one when asked', () => {
    render(
      <>
        <Menu label="Default">x</Menu>
        <Menu label="Small" size="sm">
          x
        </Menu>
      </>,
    );
    expect([heightOf('Default'), heightOf('Small')]).toEqual([['h-[2.25rem]'], ['h-[1.875rem]']]);
  });
});
