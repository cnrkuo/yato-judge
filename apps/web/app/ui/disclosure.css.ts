import { globalStyle, style } from '@vanilla-extract/css';
import { color, font, radius, space, text } from '../styles/tokens';

/** A native <details> whose summary shows the name left and an aside right. */
export const root = style({ minWidth: 0 });

const line = style({ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md });
export const summary = style([
  line,
  { cursor: 'pointer', listStyle: 'none', selectors: { '&::-webkit-details-marker': { display: 'none' } } },
]);
// display: flex drops the built-in marker, so draw one: a triangle that turns down when open.
globalStyle(`${summary} > :first-child::before`, {
  content: '',
  display: 'inline-block',
  marginRight: space.sm,
  borderStyle: 'solid',
  borderWidth: '0.3em 0 0.3em 0.5em',
  borderColor: 'transparent transparent transparent currentColor',
  transition: 'transform 0.1s',
});
globalStyle(`${root}[open] > ${summary} > :first-child::before`, { transform: 'rotate(90deg)' });
globalStyle(`${summary} > :last-child:not(:first-child)`, { color: color.muted });

/** A row with nothing to open lines its name up with the disclosures'. */
export const row = style([line]);
globalStyle(`${row} > :first-child`, { paddingLeft: '0.9em' });

export const body = style({
  marginTop: space.xs,
  padding: `${space.sm} ${space.control}`,
  border: `1px solid ${color.line}`,
  borderRadius: radius.control,
  backgroundColor: color.codeBg,
  fontFamily: font.mono,
  fontSize: text.smaller,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
});
