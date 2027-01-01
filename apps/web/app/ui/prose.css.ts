import { globalStyle, style } from '@vanilla-extract/css';
import { color, font, height, media, radius, space, text } from '../styles/tokens';
import { link } from './button.css';
import { box, frame } from './code.css';
import { visuallyHidden } from './text.css';

/** Rendered Markdown. Its elements have no classes of ours, so they are styled from here. */
export const prose = style({ lineHeight: 1.7, overflowWrap: 'break-word' });
globalStyle(`${prose} > :last-child`, { marginBottom: 0 });
globalStyle(`${prose} h1`, { fontSize: '1.5rem' });
globalStyle(`${prose} h2`, { fontSize: text.lg });
globalStyle(`${prose} h3`, { fontSize: '1.1rem' });
globalStyle(`${prose} :is(h1, h2, h3)`, { marginTop: space.lg });
globalStyle(`${prose} > :first-child`, { marginTop: 0 });
globalStyle(`${prose} table`, { width: 'auto', marginBottom: space.md, fontSize: text.sm });
globalStyle(`${prose} :is(th, td)`, { padding: `0.375rem ${space.control}`, border: `1px solid ${color.line}` });
globalStyle(`${prose} th`, { backgroundColor: color.head, color: color.muted });
globalStyle(`${prose} img`, { maxWidth: '100%' });
// The heading above footnotes: remark-rehype gives it this class, and leaves the rule to the site.
globalStyle(`${prose} .sr-only`, visuallyHidden);

globalStyle(`${prose} ${box}`, { marginBottom: space.md });
// The frame takes over the box's spacing, as much as the server's HTML gave it, so nothing moves.
globalStyle(`${prose} ${frame}`, { marginBottom: space.md });
globalStyle(`${prose} ${frame} > ${box}`, { marginBottom: 0 });

// ---- formulas (Temml's MathML)

globalStyle(`${prose} math`, {
  fontFamily: '"YATO Math", "Cambria Math", "STIX Two Math", "Latin Modern Math", math',
  fontSize: '1.1em',
});
globalStyle(`${prose} .math-display`, {
  marginBottom: space.md,
  padding: `${space.xs} 0`,
  overflowX: 'auto',
  overflowY: 'hidden',
});
globalStyle(`${prose} .math-display > math`, { display: 'block math' });
// Marked !important to win over the styles that Temml writes into the element.
globalStyle(`${prose} .temml-error`, {
  color: `${color.danger} !important`,
  fontFamily: font.mono,
  fontSize: text.sm,
  whiteSpace: 'normal !important',
});

/*
 * Samples in a statement: lib/markdown.server turns fenced `input` and
 * `output` blocks into boxes with a caption strip, in mono and unhighlighted.
 * Both names are written into HTML and looked for there, so neither is composed.
 */

export const sample = style({
  minWidth: 0,
  margin: `0 0 ${space.md}`,
  overflow: 'hidden',
  border: `1px solid ${color.line}`,
  borderRadius: radius.panel,
  backgroundColor: color.codeBg,
});
globalStyle(`${sample} > figcaption`, {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: space.sm,
  minHeight: height.sm,
  paddingInline: space.control,
  borderBottom: `1px solid ${color.line}`,
  backgroundColor: color.head,
  color: color.muted,
  fontSize: text.sm,
  fontWeight: 500,
  lineHeight: 1.5,
});
globalStyle(`${sample} > pre`, {
  margin: 0,
  padding: `0.625rem ${space.control}`,
  background: 'transparent',
  color: color.body,
  fontSize: text.sm,
  fontVariantNumeric: 'tabular-nums',
  lineHeight: 1.5,
});
/** An input with its output right after it: side by side from 768px, stacked below. */
export const samples = style({
  display: 'grid',
  gap: space.control,
  gridTemplateColumns: 'minmax(0, 1fr)',
  marginBottom: space.md,
  '@media': { [media.md]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } },
});
globalStyle(`${samples} > ${sample}`, { marginBottom: 0 });
/** The Copy button that components/markdown adds to a caption once the page has hydrated. */
export const sampleCopy = style([link.sm, { letterSpacing: 'normal', textTransform: 'none' }]);
