import { globalStyle, style } from '@vanilla-extract/css';
import { color, media, radius, space, text as textSize } from '../styles/tokens';

export const header = style({ marginBottom: space.lg });
/** A page header beside an image (a profile's avatar), which sets the spacing below. */
export const headerTight = style({ marginBottom: space.sm });
/** Title and meta, then the actions top-aligned beside them; under 768px the actions wrap below. */
export const row = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: space.md,
});
export const text = style({
  width: '100%',
  minWidth: 0,
  '@media': { [media.md]: { flex: '1 1 0%', width: 'auto' } },
});
export const title = style({ margin: 0, color: color.strong, fontSize: '2rem', fontWeight: 500, lineHeight: 1.2 });
export const meta = style({ marginTop: space.xs, color: color.muted, fontSize: textSize.sm });
/** Sub-view tabs under the header, on a rule that the current tab opens onto the page. */
export const tabs = style({ marginTop: space.md, borderBottomWidth: 1, borderColor: color.rule });
globalStyle(`${tabs} > nav`, { marginBottom: -1 });

export const avatar = style({
  width: '4rem',
  height: '4rem',
  border: `1px solid ${color.line}`,
  borderRadius: radius.control,
  objectFit: 'cover',
});
