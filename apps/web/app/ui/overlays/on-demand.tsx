import { type KeyboardEvent, type ReactNode, useState } from 'react';
import { overlay as css, css as kit } from '../classes';
import type { SelectBoxProps } from './select';

/*
 * The menu and the select, for controls of a list that few readers touch.
 * Base UI is most of what a list page would load (over 50 KB for either),
 * and a closed menu or select is only a button. So that is what the page
 * gets. The widget loads when someone reaches for the button, with a pointer,
 * a finger or the focus, and the click puts it, open, in the button's place.
 */

/** The widget once it is wanted, and what its stand-in needs to ask for it. */
function useOnDemand<Widget>(load: () => Promise<Widget>) {
  const [widget, setWidget] = useState<Widget>();
  const prepare = () => void load().catch(() => {});
  // After an update of the site the file is gone; a reload brings the new one, as React Router does for pages.
  const open = () => void load().then(setWidget, () => window.location.reload());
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
  return [widget, trigger] as const;
}

/** A `Menu` whose entries, given its parts once it has loaded, are `children`. */
export function MenuOnDemand({
  label,
  children,
}: {
  label: ReactNode;
  children: (parts: typeof import('./menu')) => ReactNode;
}) {
  const [parts, trigger] = useOnDemand(() => import('./menu'));
  if (parts) {
    return (
      <parts.Menu label={label} defaultOpen>
        {children(parts)}
      </parts.Menu>
    );
  }
  return (
    <button {...trigger} aria-haspopup="menu" aria-expanded={false} className={kit.button({ variant: 'secondary' })}>
      {label}
      <span aria-hidden className={css.caret} />
    </button>
  );
}

/** A `SelectBox`. */
export function SelectOnDemand<T extends string>(props: SelectBoxProps<T>) {
  const [parts, trigger] = useOnDemand(() => import('./select'));
  if (parts) return <parts.SelectBox {...props} defaultOpen />;
  const { value, options, label, size } = props;
  return (
    <button
      {...trigger}
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={false}
      aria-label={label}
      className={`${css.selectTrigger} ${size === 'sm' ? css.selectSmall : ''}`}>
      <span>{options.find((option) => option.value === value)?.label}</span>
    </button>
  );
}
