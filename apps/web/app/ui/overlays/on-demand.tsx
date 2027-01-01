import { type KeyboardEvent, type ReactNode, useState } from 'react';
import { m } from '~/paraglide/messages';
import { button } from '../button';
import * as menu from './menu.css';
import type { SelectBoxProps } from './select';
import * as select from './select.css';

/*
 * The menu and the select, for controls of a list that few readers touch.
 * Base UI is most of what a list page would load (over 50 KB for either),
 * and a closed menu or select is only a button. So that is what the page
 * gets. The widget loads when someone reaches for the button, with a pointer,
 * a finger or the focus, and the click puts it, open, in the button's place.
 */

/** The widget once it is wanted; until then, what its stand-in needs to ask for it, and a note if that failed. */
function useOnDemand<Widget>(load: () => Promise<Widget>) {
  const [widget, setWidget] = useState<Widget>();
  const [failed, setFailed] = useState(false);
  const prepare = () => void load().catch(() => {});
  // The connection may be down, and then the next click works. After an update of the site the file is gone, and Safari
  // never asks twice for one it did not get: there only a reload helps. But that empties the forms of the page, so it is
  // up to the reader.
  const open = () => void load().then(setWidget, () => setFailed(true));
  const trigger = {
    type: 'button',
    onPointerEnter: prepare,
    onFocus: prepare,
    onClick: open,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      open();
    },
  } as const;
  const note = failed && (
    <span role="alert" className={menu.loadFailed}>
      {m.ui_load_failed()}
    </span>
  );
  return [widget, trigger, note] as const;
}

/** A `Menu` whose entries, given its parts once it has loaded, are `children`. */
export function MenuOnDemand({
  label,
  children,
}: {
  label: ReactNode;
  children: (parts: typeof import('./menu')) => ReactNode;
}) {
  const [parts, trigger, note] = useOnDemand(() => import('./menu'));
  if (parts) {
    return (
      <parts.Menu label={label} defaultOpen>
        {children(parts)}
      </parts.Menu>
    );
  }
  return (
    <>
      <button {...trigger} aria-haspopup="menu" aria-expanded={false} className={button({ variant: 'secondary' })}>
        {label}
        <span aria-hidden className={menu.caret} />
      </button>
      {note}
    </>
  );
}

/** A `SelectBox`. */
export function SelectOnDemand<T extends string>(props: SelectBoxProps<T>) {
  const [parts, trigger, note] = useOnDemand(() => import('./select'));
  if (parts) return <parts.SelectBox {...props} defaultOpen />;
  const { value, options, label, size } = props;
  return (
    <>
      <button
        {...trigger}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={false}
        aria-label={label}
        className={`${select.trigger} ${size === 'sm' ? select.small : ''}`}>
        <span>{options.find((option) => option.value === value)?.label}</span>
      </button>
      {note}
    </>
  );
}
