import { style } from '@vanilla-extract/css';
import { color, space } from '../../styles/tokens';
import { menu } from './menu.css';

/** The list: at least as wide as its input. */
export const popup = style([menu, { minWidth: 'var(--anchor-width)', maxWidth: 'min(40rem, calc(100vw - 2rem))' }]);
/** Hidden while there are matches (Base UI keeps the element). */
export const empty = style({
  display: 'block',
  paddingInline: space.md,
  paddingBlock: space.xs,
  color: color.muted,
  ':empty': { display: 'none' },
});
