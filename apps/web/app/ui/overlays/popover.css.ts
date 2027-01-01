import { style } from '@vanilla-extract/css';
import { color, media, space } from '../../styles/tokens';
import { secondary } from '../button.css';
import { truncate } from '../text.css';
import { raised } from './raised.css';

/**
 * Native popovers (Popover, NavMenu): the browser opens and closes them,
 * with or without script, in the top layer. Each hangs under the
 * header at the content column's end or start, where its trigger is the last
 * (or first) thing in the bar: the 3rem bar centres the 2.25rem trigger,
 * and the panel starts a quarter rem below its foot.
 */
const panel = style([
  raised,
  {
    position: 'absolute',
    inset: '2.875rem auto auto',
    minWidth: '12rem',
    maxHeight: 'calc(100vh - 4rem)',
    margin: 0,
    paddingBlock: space.sm,
    color: color.body,
  },
]);
// The column is 75rem at most, centred, with 1.5rem at its sides (`container` in layout.css.ts).
const columnEdge = 'calc(max(0px, (100% - 75rem) / 2) + 1.5rem)';
export const end = style([panel, { right: space.md, '@media': { [media.md]: { right: columnEdge } } }]);
export const start = style([panel, { left: space.md, '@media': { [media.md]: { left: columnEdge } } }]);

/** A popover's entry, link or button: one full-width row. */
export const item = style({
  display: 'flex',
  alignItems: 'center',
  width: '100%',
  height: '2rem',
  paddingInline: space.md,
  backgroundColor: 'transparent',
  color: color.body,
  font: 'inherit',
  textAlign: 'start',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  ':hover': { backgroundColor: color.hover, color: color.strong, textDecoration: 'none' },
});
/** The line between a popover's groups of entries. */
export const rule = style({ marginBlock: space.sm });
/** A name on a trigger: cut short with an ellipsis, so a long one never widens the header. */
export const triggerName = style([truncate, { maxWidth: '8rem', '@media': { [media.lg]: { maxWidth: '12rem' } } }]);

/**
 * The phone menu: a popover below 768px. From there it is the header's nav,
 * in the bar's row, open or not, and never narrower than its links (the
 * brand gives way instead).
 */
export const navMenu = style([
  end,
  {
    '@media': {
      [media.md]: {
        display: 'flex',
        alignItems: 'center',
        gap: space.xs,
        position: 'static',
        minWidth: 'auto',
        maxHeight: 'none',
        padding: 0,
        overflow: 'visible',
        border: 0,
        background: 'none',
        boxShadow: 'none',
      },
    },
  },
]);
/** The phone menu's trigger, at the end of the bar; hidden from 768px, where the nav is inline. */
export const navMenuTrigger = style([
  secondary.md,
  { marginInlineStart: 'auto', '@media': { [media.md]: { display: 'none' } } },
]);
/** The account entries in the phone menu; from 768px the bar shows its own. */
export const navMenuAccount = style({ '@media': { [media.md]: { display: 'none' } } });
