import { Menu as BaseMenu } from '@base-ui/react/menu';
import type { ReactNode } from 'react';
import { button } from '../button';
import { overlay as css } from '../classes';

export function Menu({
  label,
  children,
  align = 'end',
  size = 'md',
  defaultOpen,
}: {
  label: ReactNode;
  children: ReactNode;
  align?: 'start' | 'end';
  size?: 'md' | 'sm';
  defaultOpen?: boolean;
}) {
  return (
    <BaseMenu.Root defaultOpen={defaultOpen}>
      <BaseMenu.Trigger className={button({ variant: 'secondary', size })}>
        {label}
        <span aria-hidden className={css.caret} />
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner className={css.popLayer} align={align} sideOffset={6}>
          <BaseMenu.Popup className={css.menu}>
            {/* A group, so a <MenuLabel> names the entries under it. */}
            <BaseMenu.Group>{children}</BaseMenu.Group>
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <BaseMenu.GroupLabel className={css.menuLabel}>{children}</BaseMenu.GroupLabel>;
}

export function MenuItem({
  children,
  onSelect,
  danger = false,
}: {
  children: ReactNode;
  onSelect: () => void;
  danger?: boolean;
}) {
  return (
    <BaseMenu.Item className={`${css.menuItem} ${danger ? css.menuItemDanger : ''}`} onClick={onSelect}>
      {children}
    </BaseMenu.Item>
  );
}

/** A menu entry that toggles; the menu stays open so several can be flipped. */
export function MenuCheck({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <BaseMenu.CheckboxItem
      className={css.menuItem}
      checked={checked}
      onCheckedChange={(next) => onChange(next)}
      closeOnClick={false}>
      <span className={css.menuIndicator}>
        <BaseMenu.CheckboxItemIndicator>✓</BaseMenu.CheckboxItemIndicator>
      </span>
      {children}
    </BaseMenu.CheckboxItem>
  );
}
