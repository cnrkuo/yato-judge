import { Select } from '@base-ui/react/select';
import type { ReactNode } from 'react';
import * as menu from './menu.css';
import * as css from './select.css';

export interface Option<T extends string> {
  value: T;
  label: ReactNode;
}

export interface SelectBoxProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: Option<T>[];
  /** Accessible name; the visible label is the caller's `<Field>`. */
  label: string;
  size?: 'md' | 'sm';
}

/**
 * Picks one of a few options in a toolbar. Callers use a named "all" value
 * rather than an empty string, so every option reads as a choice.
 */
export function SelectBox<T extends string>({
  value,
  onChange,
  options,
  label,
  size = 'md',
  defaultOpen,
}: SelectBoxProps<T> & { defaultOpen?: boolean }) {
  return (
    <Select.Root
      items={options}
      defaultOpen={defaultOpen}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}>
      <Select.Trigger className={`${css.trigger} ${size === 'sm' ? css.small : ''}`} aria-label={label}>
        <Select.Value />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner className={menu.popLayer} align="start" sideOffset={6} alignItemWithTrigger={false}>
          <Select.Popup className={menu.menu}>
            {options.map((option) => (
              <Select.Item key={option.value} value={option.value} className={menu.item}>
                <span className={menu.indicator}>
                  <Select.ItemIndicator>✓</Select.ItemIndicator>
                </span>
                <Select.ItemText>{option.label}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
