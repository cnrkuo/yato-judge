import { style } from '@vanilla-extract/css';
import { color, radius, space, text } from '../../styles/tokens';

/** The page's one tooltip, a popover in the top layer. Script moves it from this corner to its label. */
export const tooltip = style({
  fontSize: text.sm,
  color: color.page,
  paddingInline: space.sm,
  paddingBlock: space.xs,
  borderRadius: radius.panel,
  backgroundColor: color.strong,
  maxWidth: '18rem',
  inset: '0 auto auto 0',
});
