import { style } from '@vanilla-extract/css';
import { media, space } from '../styles/tokens';

/** The page's column: 75rem at most, with 1.5rem at the sides (1rem on a phone). */
export const container = style({
  width: '100%',
  maxWidth: '75rem',
  marginInline: 'auto',
  paddingInline: space.md,
  '@media': { [media.md]: { paddingInline: space.lg } },
});

const measured = style({ width: '100%', marginInline: 'auto' });
export const measure = {
  form: style([measured, { maxWidth: '24rem' }]),
  page: style([measured, { maxWidth: '50rem' }]),
};

export const stack = style({ display: 'flex', flexDirection: 'column', minWidth: 0 });
export const cluster = style({ display: 'flex', flexWrap: 'wrap', minWidth: 0 });
export const gap = {
  xs: style({ gap: space.xs }),
  sm: style({ gap: space.sm }),
  md: style({ gap: space.md }),
  lg: style({ gap: space.lg }),
  xl: style({ gap: space.xl }),
};
export const align = {
  start: style({ alignItems: 'flex-start' }),
  center: style({ alignItems: 'center' }),
  end: style({ alignItems: 'flex-end' }),
};
export const justify = {
  start: style({ justifyContent: 'flex-start' }),
  between: style({ justifyContent: 'space-between' }),
  end: style({ justifyContent: 'flex-end' }),
};

/** One column on a phone. */
const columns = style({ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' });
const equal = style([columns, { gap: space.md }]);
export const grid = {
  2: style([equal, { '@media': { [media.md]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } } }]),
  3: style([equal, { '@media': { [media.md]: { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' } } }]),
  tiles: style([equal, { gridTemplateColumns: 'repeat(auto-fit, minmax(9rem, 1fr))' }]),
};
const aside = style([columns, { gap: space.lg, alignItems: 'start' }]);
export const split = {
  narrow: style([aside, { '@media': { [media.lg]: { gridTemplateColumns: 'minmax(0, 1fr) 20rem' } } }]),
  wide: style([aside, { '@media': { [media.lg]: { gridTemplateColumns: 'minmax(0, 1fr) 23rem' } } }]),
  half: style([aside, { '@media': { [media.lg]: { gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)' } } }]),
};

/** Takes the room that is left in its row. */
export const grow = style({ flex: '1 1 0', width: 'auto', minWidth: 0 });

/** Text for one side of 768px: a verdict's name or its code. */
export const wideOnly = style({ display: 'none', '@media': { [media.md]: { display: 'inline' } } });
export const narrowOnly = style({ '@media': { [media.md]: { display: 'none' } } });
