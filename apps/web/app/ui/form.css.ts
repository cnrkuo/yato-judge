import { style } from '@vanilla-extract/css';
import { color, font, height, media, radius, space, text } from '../styles/tokens';

// ---- a field: label above, control, hint below

export const field = style({ display: 'block', marginBottom: 0 });
export const label = style({ display: 'block', marginBottom: space.sm, color: color.body });
/** A fieldset's legend, sized like a field label. */
export const groupLabel = style([label, { fontSize: text.md }]);
export const hint = style({ display: 'block', marginTop: space.xs, color: color.faint, fontSize: text.smaller });

// ---- text fields and selects

/** The input look: also the Base UI select trigger's, which is a button and so takes no focus border. */
const look = style({
  display: 'block',
  width: '100%',
  paddingInline: space.control,
  borderWidth: 1,
  borderColor: color.control,
  borderRadius: radius.control,
  backgroundColor: color.page,
  color: color.body,
  fontSize: text.md,
  lineHeight: 1.5,
});
/** One line, as tall as a button. */
const line = style([look, { height: height.md, paddingBlock: 0 }]);
/** Bootstrap's chevron, in a grey that suits both palettes. */
export const selectLook = style([
  line,
  {
    appearance: 'none',
    paddingRight: '2.25rem',
    backgroundImage:
      "url(\"data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3e%3cpath fill='none' stroke='%238d9298' stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='m2 5 6 6 6-6'/%3e%3c/svg%3e\")",
    backgroundPosition: 'right 0.75rem center',
    backgroundSize: '1rem 0.75rem',
    backgroundRepeat: 'no-repeat',
  },
]);
const focusBorder = style({ ':focus': { borderColor: color.ring } });
export const input = style([line, focusBorder]);
export const select = style([selectLook, focusBorder]);
/** A textarea has the input look but grows with its rows. */
export const textarea = style([look, focusBorder, { paddingBlock: '0.375rem' }]);

// What follows refines a control above, so it has to stay below them.

/** A select inside a table row: as tall as an sm button. */
export const selectSm = style({ height: height.sm, paddingLeft: space.sm, fontSize: text.sm });
/**
 * Controls that should not stretch (filters, short numbers). `auto` fits
 * the content, but never beyond its container (long option labels on a phone).
 */
export const inputWidth = {
  xs: style({ width: '6rem' }),
  sm: style({ width: '10rem' }),
  md: style({ width: '16rem' }),
  auto: style({ width: 'auto', maxWidth: '100%' }),
};
/** A field for code: a list of addresses, a template. */
export const monoInput = style({ fontFamily: font.mono, fontSize: text.sm });

// ---- slider

/** The label, and the value it reads as at the far end. */
export const sliderLabel = style([
  label,
  { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md },
]);
export const sliderValue = style({ color: color.strong, fontVariantNumeric: 'tabular-nums' });
export const slider = style({ display: 'block', width: '100%', margin: 0, accentColor: color.ink, cursor: 'pointer' });

// ---- checkboxes and switches: a control border when off, ink when on

export const check = style({ display: 'flex', alignItems: 'flex-start', gap: space.sm });
export const checkLabel = style({ minWidth: 0 });
const box = style({
  flexShrink: 0,
  appearance: 'none',
  position: 'relative',
  height: '1em',
  marginTop: '0.25em',
  border: `1px solid ${color.control}`,
  backgroundColor: color.page,
  ':checked': { borderColor: color.ink, backgroundColor: color.ink },
  ':disabled': { opacity: 0.5 },
});
export const checkInput = style([
  box,
  {
    width: '1em',
    borderRadius: radius.cell,
    selectors: {
      '&:checked::before': {
        content: '',
        position: 'absolute',
        inset: 0,
        backgroundColor: color.onInk,
        clipPath: 'polygon(20% 47%, 10% 58%, 40% 85%, 90% 30%, 80% 20%, 40% 63%)',
      },
    },
  },
]);
export const switchInput = style([
  box,
  {
    width: '2em',
    borderRadius: radius.full,
    '::before': {
      content: '',
      position: 'absolute',
      top: 2,
      left: 2,
      width: 'calc(1em - 6px)',
      height: 'calc(1em - 6px)',
      borderRadius: '50%',
      backgroundColor: color.muted,
    },
    selectors: { '&:checked::before': { backgroundColor: color.onInk, transform: 'translateX(1em)' } },
  },
]);

// ---- a form's actions

/** The row of a form's actions, bottom-left. */
const actions = style({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: space.sm });
export const footer = style([actions, { marginTop: space.md }]);
/** Sticks to the card's bottom edge while its form scrolls; spans the card's padding. */
export const footerSticky = style([
  footer,
  {
    position: 'sticky',
    bottom: 0,
    marginInline: `calc(-1 * ${space.md})`,
    marginBottom: `calc(-1 * ${space.md})`,
    paddingInline: space.md,
    paddingBlock: space.sm,
    borderTopWidth: 1,
    borderColor: color.line,
    borderBottomLeftRadius: radius.panel,
    borderBottomRightRadius: radius.panel,
    backgroundColor: color.panel,
  },
]);
/** The footer's last group (a Submit at the right): at the end of the row from 768px, after the rest below. */
export const footerEnd = style([actions, { '@media': { [media.md]: { marginInlineStart: 'auto' } } }]);
