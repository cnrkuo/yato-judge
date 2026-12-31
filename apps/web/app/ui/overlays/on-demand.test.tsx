// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Menu } from './menu';
import { MenuOnDemand, SelectOnDemand } from './on-demand';
import { SelectBox } from './select';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.doUnmock('./menu');
  vi.doUnmock('./select');
});

const sizes = [
  { value: '20', label: '20 per page' },
  { value: '50', label: '50 per page' },
];

function Sizes({ onChange = () => {} }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState('50');
  const change = (next: string) => {
    setValue(next);
    onChange(next);
  };
  return <SelectOnDemand label="Rows per page" size="sm" value={value} options={sizes} onChange={change} />;
}

const Columns = ({ onChange = () => {} }: { onChange?: (checked: boolean) => void }) => (
  <MenuOnDemand label="Columns">
    {({ MenuCheck }) => (
      <MenuCheck checked={false} onChange={onChange}>
        Score
      </MenuCheck>
    )}
  </MenuOnDemand>
);

/** What a closed trigger is to the reader: its look, its text, and what it tells assistive technology. */
const describeTrigger = (trigger: HTMLElement) => ({
  look: trigger.className,
  text: trigger.innerHTML.replace(/<!-- -->/g, ''),
  aria: ['type', 'role', 'aria-haspopup', 'aria-expanded', 'aria-label'].map((name) => trigger.getAttribute(name)),
});

describe('MenuOnDemand', () => {
  it('is the closed menu until someone reaches for it', () => {
    render(
      <>
        <Menu label="Columns">x</Menu>
        <Columns />
      </>,
    );
    const [real, stand] = screen.getAllByRole('button', { name: 'Columns' }).map(describeTrigger);
    expect(stand).toEqual(real);
  });

  it('opens on the click that asked for it, and its entries work', async () => {
    const onChange = vi.fn();
    render(<Columns onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Score' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each(['{Enter}', ' ', '{ArrowDown}'])(
    'opens from the keyboard with "%s", and gives the focus back',
    async (key) => {
      render(<Columns />);
      await userEvent.tab();
      await userEvent.keyboard(key);
      const entry = await screen.findByRole('menuitemcheckbox', { name: 'Score' });
      await vi.waitFor(() => expect(entry.closest('[role=menu]')?.contains(document.activeElement)).toBe(true));
      await userEvent.keyboard('{Escape}');
      await vi.waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Columns' }));
    },
  );
});

describe('SelectOnDemand', () => {
  it('is the closed select until someone reaches for it', () => {
    render(
      <>
        <SelectBox label="Rows per page" size="sm" value="50" options={sizes} onChange={() => {}} />
        <Sizes />
      </>,
    );
    const [real, stand] = screen.getAllByRole('combobox', { name: 'Rows per page' }).map(describeTrigger);
    expect(stand).toEqual(real);
  });

  it('opens on the click that asked for it, and shows what is picked', async () => {
    const onChange = vi.fn();
    render(<Sizes onChange={onChange} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    await userEvent.click(await screen.findByRole('option', { name: '20 per page' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('20');
    expect(screen.getByRole('combobox', { name: 'Rows per page' }).textContent).toBe('20 per page');
  });

  it('opens from the keyboard with the current option at hand', async () => {
    render(<Sizes />);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowDown}');
    const current = await screen.findByRole('option', { name: /50 per page/ });
    expect(current.getAttribute('aria-selected')).toBe('true');
  });
});

describe.each([
  { name: 'MenuOnDemand', file: './menu', role: 'button', label: 'Columns', opened: 'menu' },
  { name: 'SelectOnDemand', file: './select', role: 'combobox', label: 'Rows per page', opened: 'listbox' },
])('$name without a connection', ({ name, file, role, label, opened }) => {
  it('keeps the page as it is, says so, and opens at a later click', async () => {
    let connected = false;
    const widget = await vi.importActual(file);
    vi.resetModules();
    vi.doMock(file, () => {
      if (!connected) throw new Error('offline');
      return widget;
    });
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    const onDemand = await import('./on-demand');
    render(
      name === 'MenuOnDemand' ? (
        <onDemand.MenuOnDemand label={label}>{({ MenuLabel }) => <MenuLabel>Show</MenuLabel>}</onDemand.MenuOnDemand>
      ) : (
        <onDemand.SelectOnDemand label={label} value="50" options={sizes} onChange={() => {}} />
      ),
    );

    await userEvent.click(screen.getByRole(role, { name: label }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This could not be loaded. Try again, or reload the page.',
    );
    expect(reload).not.toHaveBeenCalled();

    connected = true;
    await userEvent.click(screen.getByRole(role, { name: label }));
    await screen.findByRole(opened);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
