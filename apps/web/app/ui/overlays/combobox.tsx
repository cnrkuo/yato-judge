import { Combobox as BaseCombobox } from '@base-ui/react/combobox';
import type { ReactNode } from 'react';
import { overlay as css } from '../classes';
import { input } from '../form.css';

/**
 * A search box with a list of matches to pick from. The caller searches
 * (`items` are already the matches) and owns the text; picking an item
 * calls `onPick` and leaves clearing the text to the caller. Enter never
 * submits a surrounding form: it picks the highlighted match or does
 * nothing.
 */
export function Combobox<T>({
  label,
  items,
  itemKey,
  itemLabel,
  renderItem,
  onPick,
  inputValue,
  onInputValueChange,
  placeholder,
  empty,
}: {
  label: string;
  items: readonly T[];
  itemKey: (item: T) => string | number;
  /** Plain text for an item, read out by screen readers. */
  itemLabel: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  onPick: (item: T) => void;
  inputValue: string;
  onInputValueChange: (value: string) => void;
  placeholder?: string;
  /** Shown in place of the list when there are no matches. */
  empty: ReactNode;
}) {
  return (
    <BaseCombobox.Root<T>
      items={items}
      filter={null}
      value={null}
      onValueChange={(item) => {
        if (item !== null) onPick(item);
      }}
      inputValue={inputValue}
      onInputValueChange={(value, details) => {
        // Only typing changes the text; picking does not fill the item in.
        if (details.reason === 'input-change' || details.reason === 'input-clear') onInputValueChange(value);
      }}
      itemToStringLabel={itemLabel}>
      <BaseCombobox.Input
        className={input}
        aria-label={label}
        placeholder={placeholder}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
        }}
      />
      <BaseCombobox.Portal>
        <BaseCombobox.Positioner className={css.popLayer} align="start" sideOffset={4}>
          <BaseCombobox.Popup className={`${css.menu} ${css.comboboxPopup}`}>
            <BaseCombobox.Empty className={css.comboboxEmpty}>{empty}</BaseCombobox.Empty>
            <BaseCombobox.List>
              {(item: T) => (
                <BaseCombobox.Item key={itemKey(item)} value={item} className={css.menuItem}>
                  {renderItem(item)}
                </BaseCombobox.Item>
              )}
            </BaseCombobox.List>
          </BaseCombobox.Popup>
        </BaseCombobox.Positioner>
      </BaseCombobox.Portal>
    </BaseCombobox.Root>
  );
}
