import { globalStyle, style } from '@vanilla-extract/css';
import { color, media, radius, space, text } from '../styles/tokens';
import { truncate } from '../ui/text.css';

/** A bar above the page header that places the page in a larger context: a contest. */
export const bar = style({
  display: 'flex',
  flexDirection: 'column',
  columnGap: space.md,
  marginBottom: space.lg,
  paddingInline: space.md,
  borderWidth: 1,
  borderColor: color.line,
  borderRadius: radius.panel,
  backgroundColor: color.head,
  '@media': { [media.md]: { flexDirection: 'row', alignItems: 'stretch', justifyContent: 'space-between' } },
});
export const name = style({
  display: 'flex',
  alignItems: 'center',
  gap: space.md,
  minWidth: 0,
  paddingBlock: space.sm,
});
export const title = style([truncate, { minWidth: 0, color: color.strong, fontWeight: 500 }]);
export const clock = style({
  flexShrink: 0,
  color: color.muted,
  fontSize: text.sm,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
});
/** Scrolls sideways inside the bar when the tabs do not fit. */
export const tabs = style({
  display: 'flex',
  alignSelf: 'flex-end',
  minWidth: 0,
  maxWidth: '100%',
  marginBottom: -1,
  overflowX: 'auto',
  scrollbarWidth: 'thin',
});
// The scroller would clip a focus ring outside the tab.
globalStyle(`${tabs} a:focus-visible`, { outlineOffset: -2 });
