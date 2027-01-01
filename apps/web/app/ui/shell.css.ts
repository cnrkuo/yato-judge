import { style } from '@vanilla-extract/css';
import { color, height, media, space, text } from '../styles/tokens';
import { container } from './layout.css';
import { truncate } from './text.css';

/** The site's frame: what the root puts around every page. */
export const page = style({ display: 'flex', flexDirection: 'column', minHeight: '100vh' });
export const main = style({ flexGrow: 1, paddingBlock: space.lg });

export const header = style({ borderBottomWidth: 1, borderColor: color.rule, backgroundColor: color.bar });
/** One row at every width: the brand, the nav (a Menu below 768px), then the account. */
export const bar = style([container, { display: 'flex', alignItems: 'center', gap: space.md, height: '3rem' }]);
/** A long site name gives way first, with an ellipsis. */
export const brand = style([
  truncate,
  {
    minWidth: 0,
    color: color.strong,
    fontSize: text.lg,
    fontWeight: 600,
    ':hover': { textDecoration: 'none' },
  },
]);
/** A row in the phone menu, plain text in the bar from 768px. */
const navItem = style({
  display: 'flex',
  alignItems: 'center',
  height: height.md,
  paddingInline: space.md,
  whiteSpace: 'nowrap',
  ':hover': { textDecoration: 'none' },
  '@media': { [media.md]: { paddingInline: space.sm } },
});
export const navLink = style([navItem, { color: color.muted, ':hover': { color: color.strong } }]);
export const navLinkActive = style([navItem, { color: color.strong, fontWeight: 600 }]);
/** The user menu, or Log in and Register: from 768px, at the end of the bar. */
export const navEnd = style({
  display: 'none',
  flexShrink: 0,
  alignItems: 'center',
  gap: space.sm,
  marginInlineStart: 'auto',
  '@media': { [media.md]: { display: 'flex' } },
});

export const footer = style({
  paddingBlock: space.md,
  borderTopWidth: 1,
  borderColor: color.line,
  color: color.faint,
  fontSize: text.smaller,
  textAlign: 'center',
});
/** A footer link to the page on screen: plain strong text, as in the header. */
export const footerLinkActive = style({ color: color.strong, fontWeight: 600, textDecoration: 'none' });
