import { globalStyle, style } from '@vanilla-extract/css';
import { color, height, space, text } from '../styles/tokens';
import { cluster, split } from './layout.css';

/** A wide table scrolls inside its card, never the page. */
export const scroller = style({ overflowX: 'auto' });

/** Hairlines between rows. */
export const root = style({ width: '100%', borderCollapse: 'collapse' });
globalStyle(`${root} :is(th, td)`, {
  padding: `${space.xs} ${space.control}`,
  borderBottom: `1px solid ${color.rule}`,
  verticalAlign: 'middle',
  // A table cell's height is its minimum: rows are 2.125rem, taller only for a control.
  height: '2.125rem',
  // A wide table scrolls in its scroller; a row never squeezes into lines.
  whiteSpace: 'nowrap',
});
// Body text is 1rem (the head labels set their own, smaller size).
globalStyle(`${root} td`, {
  fontSize: text.md,
  // The frame a scoreboard tile fills.
  position: 'relative',
  isolation: 'isolate',
});
globalStyle(`${root} > tbody > tr:last-child > :is(td, th)`, { borderBottomWidth: 0 });
// Badge rows (tags) wrap elsewhere; inside a cell they stay on one line.
globalStyle(`${root} :is(th, td) ${cluster}`, { flexWrap: 'nowrap' });
// The one underline opt-out: a link that is a whole table cell is a title, not a word in a sentence.
globalStyle(`${root} a:not([class])`, { textDecoration: 'none' });
globalStyle(`${root} a:not([class]):hover`, { textDecoration: 'underline' });
// The sidebar is 20rem wide: its tables (statistics) give up some padding so no column clips.
globalStyle(`${split.narrow} ${root} :is(th, td)`, { paddingInline: space.sm });

export const headCell = style({
  backgroundColor: color.head,
  color: color.muted,
  fontSize: '0.8125rem',
  fontWeight: 600,
  letterSpacing: '0.03em',
  textTransform: 'uppercase',
  whiteSpace: 'nowrap',
});
export const sortButton = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: space.xs,
  padding: 0,
  borderWidth: 0,
  backgroundColor: 'transparent',
  color: 'inherit',
  font: 'inherit',
  letterSpacing: 'inherit',
  textTransform: 'inherit',
  ':hover': { color: color.strong },
});
export const sortIcon = { idle: style({ opacity: 0.25 }), active: style({ color: color.link }) };

export const row = style({ ':hover': { backgroundColor: color.hover } });
/** The viewer's own row on a scoreboard. */
export const rowHighlight = style({ backgroundColor: color.own });
/** Dims the body while newer data is on its way. */
export const stale = style({ opacity: 0.5 });

export const align = {
  left: style({ textAlign: 'start' }),
  right: style({ textAlign: 'end' }),
  center: style({ textAlign: 'center' }),
};
/** Body cells' figures: digits of one width, in the text face. */
const figures = style({ fontVariantNumeric: 'tabular-nums' });
export const kind = { text: '', numeric: figures, id: figures };

/**
 * Scoreboard tiles: two short lines, the tint filling the table cell edge to
 * edge, so tiles in a row touch and only the row's rule divides them. The
 * tint is the cell's, drawn by ::before, as tall as the row's tallest cell.
 */
export const scoreCell = style({
  minWidth: '3.5rem',
  fontVariantNumeric: 'tabular-nums',
  lineHeight: 1.25,
  textAlign: 'center',
  '::before': { content: '', position: 'absolute', inset: 0, zIndex: -1, backgroundColor: 'inherit' },
});
globalStyle(`${scoreCell} a`, { color: 'inherit' });
export const scoreCellSub = style({ display: 'block', fontSize: '0.75rem', fontWeight: 400 });
/** A scored cell's link to the submission it counts. */
export const scoreLink = style({
  display: 'block',
  color: 'inherit',
  textDecoration: 'none',
  selectors: { '&:hover, &:focus-visible': { textDecoration: 'underline' } },
});

const bar = style({ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.md });
export const toolbar = style([
  bar,
  { alignItems: 'flex-end', padding: space.md, borderBottomWidth: 1, borderColor: color.rule },
]);
/** The count at the left; the per-page select and the pager grouped at the right. */
export const footer = style([
  bar,
  {
    alignItems: 'center',
    paddingInline: space.md,
    paddingBlock: space.sm,
    borderTopWidth: 1,
    borderColor: color.rule,
    color: color.muted,
    fontSize: text.sm,
  },
]);
export const footerEnd = style({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: space.md });

/** Previous / next page: sm-high links, underlined on hover; at either end, plain text. */
export const pager = style({ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: space.sm });
export const pagerOff = style({
  display: 'inline-flex',
  alignItems: 'center',
  height: height.sm,
  paddingInline: space.sm,
});
export const pagerLink = style([
  pagerOff,
  { color: color.link, ':hover': { color: color.linkHover, textDecorationLine: 'underline' } },
]);
