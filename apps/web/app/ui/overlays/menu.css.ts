import { style } from '@vanilla-extract/css';
import { color, space, text } from '../../styles/tokens';
import { raised } from './raised.css';

/** A menu's box, and a select's and a combobox's list. */
export const menu = style([
  raised,
  { minWidth: '11rem', maxHeight: '20rem', paddingBlock: space.sm, overflowY: 'auto' },
]);
/** The positioner around it: Base UI's place the popups; this keeps Bootstrap's stacking order. */
export const popLayer = style({ zIndex: 1000 });

export const item = style({
  display: 'flex',
  alignItems: 'center',
  gap: space.sm,
  paddingInline: space.md,
  paddingBlock: space.xs,
  color: color.body,
  cursor: 'pointer',
  WebkitUserSelect: 'none',
  userSelect: 'none',
  selectors: {
    // The highlight shows where the keyboard is, in place of the focus ring.
    '&[data-highlighted]': { outlineStyle: 'none', backgroundColor: color.hover, color: color.strong },
  },
});
/** An entry that deletes something stays red when it is highlighted. */
export const itemDanger = style([
  item,
  { color: color.danger, selectors: { '&[data-highlighted]': { color: color.danger } } },
]);
export const indicator = style({ display: 'inline-flex', justifyContent: 'center', width: '1rem', color: color.link });
export const label = style({ paddingInline: space.md, paddingBlock: space.xs, color: color.muted, fontSize: text.sm });

/** The triangle on a button that opens a menu. Drawn, because the interface font has no such character. */
export const caret = style({
  display: 'inline-block',
  marginTop: '0.2em',
  borderStyle: 'solid',
  borderWidth: '0.5em 0.25em 0',
  borderColor: 'currentColor transparent transparent',
});
/** Says that a menu or select list did not load: the last line of the control's row, so what is there stays put. */
export const loadFailed = style({
  order: 1,
  width: 0,
  minWidth: '100%',
  color: color.danger,
  fontSize: text.sm,
  textAlign: 'end',
});
