import { globalStyle, style } from '@vanilla-extract/css';
import { color, media, space, text as textSize } from '../styles/tokens';
import { raised } from '../ui/overlays/raised.css';

/**
 * An error's picture and its text: side by side from 768px, the picture on
 * top below that. The text comes first in the page, for screen readers.
 */
export const root = style({
  display: 'flex',
  flexDirection: 'column-reverse',
  gap: space.lg,
  '@media': {
    [media.md]: {
      flexDirection: 'row-reverse',
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.xl,
      minHeight: '70vh',
    },
  },
});
export const text = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: space.md,
  minWidth: 0,
  overflowWrap: 'anywhere',
  '@media': { [media.md]: { maxWidth: '24rem' } },
});
export const picture = style({ width: '100%', maxWidth: '30rem', '@media': { [media.md]: { flex: '1 1 0%' } } });
export const image = style([raised, { display: 'block', width: '100%', height: 'auto' }]);
export const credit = style({ marginTop: space.sm, color: color.faint, fontSize: textSize.smaller });
globalStyle(`${credit} a`, { color: 'inherit' });
