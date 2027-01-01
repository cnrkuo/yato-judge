import { style } from '@vanilla-extract/css';
import { color, media, space, text as textSize } from '../styles/tokens';

export const list = style({ margin: 0, padding: 0, listStyleType: 'none' });
/** Text left, control right and centred; stacked below 576px. */
export const row = style({
  display: 'flex',
  flexDirection: 'column',
  columnGap: space.md,
  rowGap: space.sm,
  paddingInline: space.md,
  paddingBlock: space.sm,
  borderBottomWidth: 1,
  borderColor: color.line,
  ':last-child': { borderBottomWidth: 0 },
  '@media': { [media.sm]: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' } },
});
export const text = style({ minWidth: 0 });
export const title = style({ color: color.strong, fontWeight: 500 });
export const description = style({ marginTop: '0.125rem', color: color.muted, fontSize: textSize.sm });
export const control = style({ flexShrink: 0 });
