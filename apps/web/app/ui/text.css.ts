import { style } from '@vanilla-extract/css';
import { color, space, text } from '../styles/tokens';

export const muted = style({ color: color.muted });
export const small = style({ fontSize: text.smaller });
export const nowrap = style({ whiteSpace: 'nowrap' });
/** Numbers and IDs: the text face, every digit the same width. The monospace face is for code. */
export const mono = style({ fontVariantNumeric: 'tabular-nums' });
/** One line, cut short with an ellipsis. */
export const truncate = style({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
/** Keeps the text's own line breaks, and breaks a line that is too long. */
export const preWrap = style({ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' });
/** What a card or a page says when it has nothing to show. */
export const empty = style({ margin: 0, paddingBlock: space.xl, color: color.muted, textAlign: 'center' });
/** Off the screen, yet read by screen readers. Shared with the class that Markdown's footnotes bring. */
export const visuallyHidden = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  borderWidth: 0,
  overflow: 'hidden',
  clip: 'rect(0,0,0,0)',
  whiteSpace: 'nowrap',
} as const;
/** Read aloud, never seen. */
export const srOnly = style(visuallyHidden);
