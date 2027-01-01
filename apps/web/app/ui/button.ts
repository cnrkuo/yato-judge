import { danger, link, primary, secondary, block as wide } from './button.css';

const variants = { primary, secondary, danger, link };

export type ButtonVariant = keyof typeof variants;

/** A button's class names, for the elements that `Button` and `ButtonLink` do not draw: a menu's trigger, a dialog's. */
export function button({
  variant = 'primary',
  size = 'md',
  block = false,
}: {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  block?: boolean;
} = {}): string {
  return block ? `${variants[variant][size]} ${wide}` : variants[variant][size];
}
