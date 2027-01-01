import { globalStyle, style } from '@vanilla-extract/css';
import { color, radius, space, text } from '../styles/tokens';
import { link, secondary } from './button.css';

// ---- highlighted code

/**
 * Container of Shiki's output. A class name of its own, never composed: the
 * Markdown pipeline writes it into HTML, and components/markdown looks for it.
 * The syntax colours are variables in app.css.
 */
export const box = style({
  overflowX: 'auto',
  border: `1px solid ${color.line}`,
  borderRadius: radius.panel,
  backgroundColor: color.codeBg,
});
globalStyle(`${box} pre`, {
  minWidth: 'max-content',
  margin: 0,
  padding: `${space.control} 0`,
  background: 'transparent',
  fontSize: text.sm,
  lineHeight: 1.5,
});
globalStyle(`${box} code`, { display: 'block', counterReset: 'line', color: 'inherit', fontSize: 'inherit' });
globalStyle(`${box} .line`, { display: 'inline-block', minWidth: '100%', paddingInline: space.md });

export const numbered = style({});
globalStyle(`${numbered} .line`, { paddingLeft: 0 });
globalStyle(`${numbered} .line::before`, {
  content: 'counter(line)',
  counterIncrement: 'line',
  display: 'inline-block',
  width: '3rem',
  marginRight: space.md,
  paddingRight: space.sm,
  borderRight: `1px solid ${color.line}`,
  color: color.faint,
  textAlign: 'right',
  userSelect: 'none',
});
/** Long content scrolls inside the block instead of stretching the page. */
export const scroll = style({ maxHeight: '36rem', overflowY: 'auto' });

/**
 * A code box with its Copy button (components/markdown, ui/code), added once
 * the page has hydrated: the button stays put while the code scrolls.
 */
export const frame = style({ position: 'relative' });
// The button lies over the box's top right corner: keep the code's end clear of it (--oj-copy-width, its widest,
// "Copied", plus its inset).
globalStyle(`${frame} ${box} pre`, { paddingRight: 'var(--oj-copy-width, 5.5rem)' });
export const copy = style([
  link.sm,
  {
    position: 'absolute',
    top: '0.375rem',
    right: '0.375rem',
    paddingInline: space.sm,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.raised,
  },
]);

// ---- the editor

/**
 * <CodeInput>, <MarkdownInput>: Monaco is laid over the textarea, which keeps the box. The
 * frame looks like an input (`input` in form.css.ts), and shows the focus ring when Monaco
 * has the focus. Monaco takes its background from the frame's.
 */
export const editor = style({ position: 'relative' });
export const editorHost = style({ position: 'absolute', inset: 0, pointerEvents: 'none' });
export const editorReady = style([editor]);
globalStyle(`${editorReady} > textarea`, { visibility: 'hidden' });
globalStyle(`${editorReady} > ${editorHost}`, {
  overflow: 'hidden',
  pointerEvents: 'auto',
  border: `1px solid ${color.control}`,
  borderRadius: radius.control,
  backgroundColor: color.codeBg,
});
globalStyle(`${editorReady} > ${editorHost}:focus-within`, {
  outline: `2px solid ${color.ring}`,
  outlineOffset: 1,
});

// ---- a file picker drawn as a link or a button: a label around a hidden input, whose focus ring it shows

const file = style({
  selectors: { '&:has(:focus-visible)': { outline: `2px solid ${color.ring}`, outlineOffset: 1 } },
});
export const fileLink = style([link.sm, file, { marginTop: space.xs }]);
export const fileButton = style([secondary.md, file]);
