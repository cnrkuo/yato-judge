import { style, styleVariants } from '@vanilla-extract/css';
import { color, radius, space } from '../styles/tokens';

const status = {
  success: { ink: color.success, tint: color.successBg, line: color.successLine },
  danger: { ink: color.danger, tint: color.dangerBg, line: color.dangerLine },
  warning: { ink: color.warning, tint: color.warningBg, line: color.warningLine },
  info: { ink: color.info, tint: color.infoBg, line: color.infoLine },
};
const block = { neutral: { ink: color.body, tint: color.raised, line: color.line }, ...status };
const tag = { neutral: { ink: color.muted, tint: color.head, line: color.rule }, ...status };

/** A tinted block or table cell with matching text. */
export const fill = styleVariants(block, ({ ink, tint }) => ({ color: ink, backgroundColor: tint }));

const box = style({ display: 'block', paddingInline: space.md, borderWidth: 1, borderRadius: radius.panel });
export const alert = styleVariants(block, ({ ink, tint, line }) => [
  box,
  { paddingBlock: space.sm, borderColor: line, backgroundColor: tint, color: ink },
]);
/** A larger box, with a `fill`. */
export const notice = style([box, { paddingBlock: space.md }]);

/** A small square tag. */
const badgeBase = style({
  display: 'inline-block',
  paddingInline: '0.5em',
  paddingBlock: '0.25em',
  borderWidth: 1,
  borderRadius: radius.control,
  fontSize: '0.75em',
  fontWeight: 500,
  lineHeight: 1,
  whiteSpace: 'nowrap',
});
export const badge = styleVariants(tag, ({ ink, tint, line }) => [
  badgeBase,
  { borderColor: line, backgroundColor: tint, color: ink },
]);
/** A badge the reader has switched on: blue, whatever its tone. */
export const badgeActive = style([
  badgeBase,
  { borderColor: color.ink, backgroundColor: color.ink, color: color.onInk },
]);

/** Verdict text, in its kind's colour. */
export const verdict = styleVariants(color.verdict, (ink) => ({ color: ink, fontWeight: 600 }));
