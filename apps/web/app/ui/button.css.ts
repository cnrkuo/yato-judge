import { keyframes, style } from '@vanilla-extract/css';
import { color, height, radius, space, text } from '../styles/tokens';

const base = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: space.sm,
  borderRadius: radius.control,
  lineHeight: 1.5,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  WebkitUserSelect: 'none',
  userSelect: 'none',
  ':disabled': { opacity: 0.65, pointerEvents: 'none' },
});

/**
 * One height per size, shared by every control: buttons, inputs, selects,
 * menu triggers and the file picker. md sits in forms, page headers and
 * toolbars; sm in table rows and the listing footer. The text is centred
 * by the box, so no vertical padding.
 */
const box = {
  md: style([
    base,
    { height: height.md, paddingInline: space.control, paddingBlock: 0, borderWidth: 1, fontSize: text.md },
  ]),
  sm: style([base, { height: height.sm, paddingInline: space.sm, paddingBlock: 0, borderWidth: 1, fontSize: text.sm }]),
};

const ink = style({
  borderColor: color.ink,
  backgroundColor: color.ink,
  color: color.onInk,
  ':hover': { borderColor: color.inkHover, backgroundColor: color.inkHover },
});
export const primary = { md: style([box.md, ink]), sm: style([box.sm, ink]) };

const outline = style({
  borderColor: color.control,
  backgroundColor: 'transparent',
  color: color.body,
  selectors: { '&:hover, &[aria-current=page]': { backgroundColor: color.hover, color: color.strong } },
});
export const secondary = { md: style([box.md, outline]), sm: style([box.sm, outline]) };

const warn = style({
  // A grey border: the danger tone's own would not reach 3 : 1.
  borderColor: color.control,
  backgroundColor: 'transparent',
  color: color.danger,
  ':hover': { backgroundColor: color.dangerBg },
});
export const danger = { md: style([box.md, warn]), sm: style([box.sm, warn]) };

/** Drawn as a link: it keeps the type size but has no box. */
const plain = style([
  base,
  { color: color.link, ':hover': { color: color.linkHover, textDecorationLine: 'underline' } },
]);
export const link = { md: style([plain, { fontSize: text.md }]), sm: style([plain, { fontSize: text.sm }]) };

export const block = style({ width: '100%' });

const turn = keyframes({ to: { transform: 'rotate(360deg)' } });
export const spinner = style({
  display: 'inline-block',
  width: '1em',
  height: '1em',
  borderWidth: 2,
  borderColor: 'currentColor',
  borderRightColor: 'transparent',
  borderRadius: radius.full,
  animation: `${turn} 1s linear infinite`,
});

/** A link in a row of md controls (a toolbar's Clear): link text, centred on the controls' height. */
export const controlLink = style({
  display: 'inline-flex',
  alignItems: 'center',
  height: height.md,
  color: color.link,
  whiteSpace: 'nowrap',
  ':hover': { color: color.linkHover, textDecorationLine: 'underline' },
});
