import { style } from '@vanilla-extract/css';
import { color, radius, space, text } from '../styles/tokens';

export const card = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  borderWidth: 1,
  borderColor: color.line,
  borderRadius: radius.panel,
  backgroundColor: color.panel,
  overflowWrap: 'break-word',
});
/** Clips an edge-to-edge table to the card's rounded corners. */
export const flush = style([card, { overflow: 'hidden' }]);

/** A strip at the card's top; the one at its bottom has the card's own colour. */
export const header = style({
  paddingInline: space.md,
  paddingBlock: space.sm,
  borderBottomWidth: 1,
  borderColor: color.line,
  backgroundColor: color.head,
});
export const title = style({ margin: 0, color: color.strong, fontSize: text.md, fontWeight: 500, lineHeight: 1.5 });
export const body = style({ padding: space.md });
export const section = style([body, { borderTopWidth: 1, borderColor: color.line }]);
export const footer = style({
  paddingInline: space.md,
  paddingBlock: space.sm,
  borderTopWidth: 1,
  borderColor: color.line,
});

/** Rows that run edge to edge in a flush card. */
export const list = style({ margin: 0, padding: 0, listStyleType: 'none' });
export const listItem = style({
  display: 'flex',
  alignItems: 'center',
  gap: space.md,
  paddingInline: space.md,
  paddingBlock: space.sm,
  borderBottomWidth: 1,
  borderColor: color.line,
  ':last-child': { borderBottomWidth: 0 },
});
