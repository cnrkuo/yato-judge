/**
 * The names a style is written in (see the .css.ts files next to the
 * components). Colours, fonts and corners are variables from app.css, so one
 * style serves both palettes: `data-theme` on <html> swaps the values, never
 * the classes. Sizes that repeat have a name here; one that belongs to a
 * single component stays with it, as a plain value.
 */

export const color = {
  page: 'var(--oj-page)',
  panel: 'var(--oj-panel)',
  head: 'var(--oj-head)',
  hover: 'var(--oj-hover)',
  raised: 'var(--oj-raised)',
  own: 'var(--oj-own)',
  line: 'var(--oj-line)',
  rule: 'var(--oj-rule)',
  control: 'var(--oj-control)',
  strong: 'var(--oj-strong)',
  body: 'var(--oj-body)',
  muted: 'var(--oj-muted)',
  faint: 'var(--oj-faint)',
  link: 'var(--oj-link)',
  linkHover: 'var(--oj-link-hover)',
  codeBg: 'var(--oj-code-bg)',
  code: 'var(--oj-code)',
  ink: 'var(--oj-ink)',
  inkHover: 'var(--oj-ink-hover)',
  onInk: 'var(--oj-on-ink)',
  ring: 'var(--oj-ring)',
  bar: 'var(--oj-bar)',
  shadow: 'var(--oj-shadow)',
  backdrop: 'var(--oj-backdrop)',
  success: 'var(--oj-success)',
  successBg: 'var(--oj-success-bg)',
  successLine: 'var(--oj-success-line)',
  danger: 'var(--oj-danger)',
  dangerBg: 'var(--oj-danger-bg)',
  dangerLine: 'var(--oj-danger-line)',
  warning: 'var(--oj-warning)',
  warningBg: 'var(--oj-warning-bg)',
  warningLine: 'var(--oj-warning-line)',
  info: 'var(--oj-info)',
  infoBg: 'var(--oj-info-bg)',
  infoLine: 'var(--oj-info-line)',
  verdict: {
    accepted: 'var(--oj-verdict-accepted)',
    presentation: 'var(--oj-verdict-presentation)',
    wrong: 'var(--oj-verdict-wrong)',
    limit: 'var(--oj-verdict-limit)',
    output: 'var(--oj-verdict-output)',
    runtime: 'var(--oj-verdict-runtime)',
    compile: 'var(--oj-verdict-compile)',
    restricted: 'var(--oj-verdict-restricted)',
    neutral: 'var(--oj-verdict-neutral)',
  },
} as const;

export const font = { sans: 'var(--oj-font-sans)', mono: 'var(--oj-font-mono)' } as const;

export const radius = {
  panel: 'var(--oj-radius-panel)',
  control: 'var(--oj-radius-control)',
  cell: 'var(--oj-radius-cell)',
  grid: 'var(--oj-radius-grid)',
  /** A pill, or a circle. */
  full: 'calc(infinity * 1px)',
} as const;

/** Gaps and padding; `control` is the side padding of a button or a field. */
export const space = { xs: '0.25rem', sm: '0.5rem', control: '0.75rem', md: '1rem', lg: '1.5rem', xl: '3rem' } as const;

/** Text sizes; `smaller` is relative to the text around it. */
export const text = { sm: '0.875rem', md: '1rem', lg: '1.25rem', smaller: '0.875em' } as const;

/** How tall every control is: a button, a field, a select. */
export const height = { sm: '1.875rem', md: '2.25rem' } as const;

/** From this width up; the styles outside a media query are a phone's. */
export const media = {
  sm: '(min-width: 576px)',
  md: '(min-width: 768px)',
  lg: '(min-width: 992px)',
  xl: '(min-width: 1200px)',
} as const;
