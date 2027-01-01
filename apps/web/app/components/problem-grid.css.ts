import { style } from '@vanilla-extract/css';
import { color, font, media, radius, space, text } from '../styles/tokens';

/** Every problem number: rows of 5, 10 or 20, by width, so 1, 11, 21… line up. */
export const grid = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
  gap: 2,
  margin: 0,
  padding: 0,
  listStyleType: 'none',
  '@media': {
    [media.sm]: { gridTemplateColumns: 'repeat(10, minmax(0, 1fr))' },
    [media.lg]: { gridTemplateColumns: 'repeat(20, minmax(0, 1fr))' },
  },
});

const number = style({
  display: 'block',
  padding: `${space.xs} 0`,
  borderRadius: radius.grid,
  fontFamily: font.mono,
  fontSize: text.sm,
  fontVariantNumeric: 'tabular-nums',
  textAlign: 'center',
  textDecoration: 'none',
});
const link = style([number, { ':hover': { textDecoration: 'underline' } }]);
/** One number, tinted by the user's standing on that problem. */
export const cell = {
  solved: style([link, { backgroundColor: color.successBg, color: color.success }]),
  tried: style([link, { backgroundColor: color.warningBg, color: color.warning }]),
  untouched: style([number, { color: color.faint }]),
};

const square = style({
  display: 'inline-block',
  width: '0.875rem',
  height: '0.875rem',
  borderWidth: 1,
  borderRadius: radius.grid,
  verticalAlign: '-0.125rem',
});
/** The colour key above the grid. */
export const swatch = {
  solved: style([square, { borderColor: color.successLine, backgroundColor: color.successBg }]),
  tried: style([square, { borderColor: color.warningLine, backgroundColor: color.warningBg }]),
};
