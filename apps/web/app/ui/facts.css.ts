import { globalStyle, style } from '@vanilla-extract/css';
import { color, radius, space, text } from '../styles/tokens';

/** A headline number in a box of its own. */
export const stat = style({
  paddingInline: space.md,
  paddingBlock: space.sm,
  borderWidth: 1,
  borderColor: color.line,
  borderRadius: radius.panel,
  backgroundColor: color.panel,
});
export const statLabel = style({ color: color.muted, fontSize: text.smaller });
export const statValue = style({ margin: 0, color: color.strong, fontSize: text.lg, fontWeight: 600 });

export const details = style({ marginBottom: 0 });
/** A "Details" card: one fact per row, label on the left, value on the right, a rule between rows. */
export const row = style({
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  gap: space.md,
  padding: '0.375rem 0',
  borderBottom: `1px solid ${color.line}`,
  ':first-child': { paddingTop: 0 },
  ':last-child': { paddingBottom: 0, borderBottom: 0 },
});
globalStyle(`${row} > dd`, { minWidth: 0, overflowWrap: 'anywhere' });
export const label = style({ color: color.muted, fontWeight: 400 });
export const value = style({ margin: 0, textAlign: 'end' });
