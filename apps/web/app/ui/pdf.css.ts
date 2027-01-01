import { style } from '@vanilla-extract/css';
import { color, radius, space } from '../styles/tokens';

/** PDF statement viewer: pages stacked, each framed. */
export const viewer = style({ display: 'flex', flexDirection: 'column', gap: space.md });
export const page = style({
  maxWidth: '100%',
  overflow: 'hidden',
  border: `1px solid ${color.line}`,
  borderRadius: radius.control,
});
/** Holds the place of a page that is not drawn. */
export const slot = style({ display: 'block', width: '100%', height: 'auto' });
