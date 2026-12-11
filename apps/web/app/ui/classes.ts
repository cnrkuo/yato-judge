/**
 * Every class name the interface uses, in one place. Styling is Bootstrap 5
 * in its dark colour mode; the `oj-*` names are the few additions in
 * `styles/app.css` for things Bootstrap has no utility for.
 *
 * Components in `ui/` read from here, and pages only use those components,
 * so a visual decision (say, how a secondary button looks) is made once.
 */

export type Tone = 'neutral' | 'primary' | 'success' | 'danger' | 'warning' | 'info';
/** Bootstrap's name for each tone. */
const bs: Record<Tone, string> = {
  neutral: 'secondary',
  primary: 'primary',
  success: 'success',
  danger: 'danger',
  warning: 'warning',
  info: 'info',
};
const tones = Object.keys(bs) as Tone[];
const byTone = (build: (name: string, tone: Tone) => string) =>
  Object.fromEntries(tones.map((tone) => [tone, build(bs[tone], tone)])) as Record<Tone, string>;

/** Kinds of verdict; each has its own colour (see `--oj-verdict-*` in app.css). */
export type VerdictKind =
  | 'accepted'
  | 'presentation'
  | 'wrong'
  | 'limit'
  | 'output'
  | 'runtime'
  | 'compile'
  | 'restricted'
  | 'neutral';
export const VERDICT_KINDS: readonly VerdictKind[] = [
  'accepted',
  'presentation',
  'wrong',
  'limit',
  'output',
  'runtime',
  'compile',
  'restricted',
  'neutral',
];

type Gap = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
const gapClass: Record<Gap, string> = { xs: 'gap-1', sm: 'gap-2', md: 'gap-3', lg: 'gap-4', xl: 'gap-5' };

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'link';
const buttonVariant: Record<ButtonVariant, string> = {
  primary: 'btn btn-primary oj-btn-primary',
  // Bootstrap's outline colours are too dim on the dark background; the
  // oj- classes keep its behaviour and swap in readable text colours.
  secondary: 'btn btn-outline-secondary oj-btn-secondary',
  danger: 'btn btn-outline-danger oj-btn-danger',
  link: 'btn btn-link p-0 align-baseline',
};

export const css = {
  container: 'container-xl',

  // ---- layout
  stack: ({ gap = 'md' }: { gap?: Gap } = {}) => `d-flex flex-column oj-min0 ${gapClass[gap]}`,
  cluster: ({
    gap = 'sm',
    align = 'center',
    justify = 'start',
  }: {
    gap?: Gap;
    align?: 'start' | 'center' | 'end';
    justify?: 'start' | 'between' | 'end';
  } = {}) => `d-flex flex-wrap oj-min0 ${gapClass[gap]} align-items-${align} justify-content-${justify}`,
  grid: ({ columns = 2 }: { columns?: 2 | 3 | 'tiles' } = {}) => `oj-grid oj-grid-${columns}`,
  split: ({ aside = 'narrow' }: { aside?: 'narrow' | 'wide' | 'half' } = {}) => `oj-split oj-split-${aside}`,
  measure: { form: 'oj-measure-form', page: 'oj-measure-page' },

  // ---- buttons
  button: ({
    variant = 'primary',
    size = 'md',
    block = false,
  }: {
    variant?: ButtonVariant;
    size?: 'md' | 'sm';
    block?: boolean;
  } = {}) => `${buttonVariant[variant]}${size === 'sm' && variant !== 'link' ? ' btn-sm' : ''}${block ? ' w-100' : ''}`,
  spinner: 'spinner-border spinner-border-sm',

  // ---- card
  card: 'card',
  /** Clips an edge-to-edge table to the card's rounded corners. */
  cardFlush: 'card overflow-hidden',
  cardHeader: 'card-header',
  cardTitle: 'h6 mb-0',
  cardBody: 'card-body',
  cardSection: 'card-body border-top',
  cardFooter: 'card-footer',

  // ---- page header
  pageHeader: 'd-flex flex-wrap justify-content-between align-items-end gap-3 mb-4',
  /** A page header beside an image (a profile's avatar), which sets the spacing below. */
  pageHeaderTight: 'd-flex flex-wrap justify-content-between align-items-end gap-3 mb-2',
  /** A bar above the page header that places the page in a larger context (a contest). */
  contextBar: 'd-block mb-4',
  pageTitle: 'h2 mb-0',
  pageMeta: 'text-body-secondary small mt-1',

  // ---- forms
  field: 'd-block mb-0',
  fieldLabel: 'form-label',
  /** A fieldset's legend, sized like a field label: Bootstrap's reboot sizes legends as headings. */
  groupLabel: 'form-label fs-6',
  fieldHint: 'form-text',
  // `oj-control` gives fields a border that stands out against the page (3 : 1).
  input: 'form-control oj-control',
  select: 'form-select oj-control',
  check: 'form-check mb-0',
  checkInput: 'form-check-input oj-control',
  checkLabel: 'form-check-label',
  switch: 'form-check form-switch mb-0',
  /**
   * Controls that should not stretch (filters, short numbers). `auto` fits
   * the content, but never beyond its container (long option labels on a phone).
   */
  inputWidth: { xs: 'oj-w-xs', sm: 'oj-w-sm', md: 'oj-w-md', auto: 'w-auto mw-100' },
  monoInput: 'font-monospace oj-code-size',

  // ---- tones
  /**
   * Coloured text only — for values inside tables. The `-emphasis` shades
   * are Bootstrap's dark-mode text colours; the plain `text-success` and
   * `text-danger` fall below 4.5 : 1 on the dark background.
   */
  toneText: byTone((name, tone) =>
    tone === 'neutral' ? 'fw-semibold text-body-secondary' : `fw-semibold text-${name}-emphasis`,
  ),
  /** Tinted block or table cell with matching text. */
  toneFill: byTone((name) => `bg-${name}-subtle text-${name}-emphasis`),
  alert: byTone((name) => `alert alert-${name} py-2 mb-0`),
  badge: byTone(
    (name) => `badge rounded-1 fw-medium bg-${name}-subtle text-${name}-emphasis border border-${name}-subtle`,
  ),
  notice: 'rounded p-3',
  /** Verdict text, in its kind's colour. */
  verdictText: Object.fromEntries(VERDICT_KINDS.map((kind) => [kind, `fw-semibold oj-verdict-${kind}`])) as Record<
    VerdictKind,
    string
  >,

  // ---- data display
  stat: 'card card-body py-2',
  /** A "Details" card: label on the left, value on the right, a rule between rows. */
  details: 'oj-details mb-0',
  detailsRow: 'oj-details-row',
  detailsLabel: 'fw-normal text-body-secondary',
  detailsValue: 'mb-0 text-end',
  statLabel: 'small text-body-secondary',
  statValue: 'fs-5 fw-semibold mb-0',
  empty: 'text-center text-body-secondary py-5 mb-0',
  /** A profile's grid of problem numbers: 5, 10 or 20 to a row, by width. */
  problemGrid: 'oj-problem-grid list-unstyled mb-0',
  /** One number in the grid, tinted by the user's standing on that problem. */
  problemCell: {
    solved: 'oj-problem-cell bg-success-subtle text-success-emphasis',
    tried: 'oj-problem-cell bg-warning-subtle text-warning-emphasis',
    untouched: 'oj-problem-cell text-body-secondary',
  },
  /** The colour key above the grid. */
  problemSwatch: {
    solved: 'oj-problem-swatch bg-success-subtle border border-success-subtle',
    tried: 'oj-problem-swatch bg-warning-subtle border border-warning-subtle',
  },
  list: 'list-group list-group-flush',
  listItem: 'list-group-item d-flex align-items-center gap-3',
  avatar: 'rounded border oj-avatar',

  // ---- text helpers
  muted: 'text-body-secondary',
  small: 'small',
  nowrap: 'text-nowrap',
  /** Shown only from the `md` breakpoint up, and only below it. */
  wideOnly: 'd-none d-md-inline',
  narrowOnly: 'd-md-none',
  numeric: 'oj-num',
  truncate: 'text-truncate',
  grow: 'oj-grow',
  preWrap: 'oj-pre-wrap mb-0',
  srOnly: 'visually-hidden',
};

export const table = {
  scroller: 'table-responsive',
  table: 'table table-hover table-sm align-middle mb-0 oj-table',
  headCell: 'oj-th',
  sortButton: 'oj-sort',
  sortIcon: { idle: 'opacity-25', active: 'text-primary' },
  row: '',
  /** The viewer's own row on a scoreboard. */
  rowHighlight: 'oj-row-own',
  align: { left: 'text-start', right: 'text-end oj-num', center: 'text-center' },
  /** Scoreboard cells: fixed width, two short lines. */
  scoreCell: 'oj-score-cell',
  scoreCellSub: 'oj-score-sub',
  /** A scored cell's link to the submission it counts. */
  scoreLink: 'oj-score-link',
  toolbar: 'd-flex flex-wrap justify-content-between align-items-end gap-3 p-3 border-bottom',
  footer:
    'd-flex flex-wrap justify-content-between align-items-center gap-3 px-3 py-2 border-top small text-body-secondary',
  /** Previous / next page: plain links, underlined on hover; at either end, plain text. */
  pager: 'd-inline-flex flex-wrap align-items-baseline gap-3',
  pagerLink: 'oj-pager-link',
  /** Dims the body while newer data is on its way. */
  stale: 'opacity-50',
};

/** Base UI primitives with the look of Bootstrap components. */
export const overlay = {
  // `position-static` keeps the menu in flow inside Base UI's positioner.
  menu: 'dropdown-menu show position-static shadow oj-pop',
  /** The positioner around a menu or select list, at Bootstrap's dropdown z-index. */
  popLayer: 'oj-pop-layer',
  /** The positioner around a tooltip, at Bootstrap's tooltip z-index. */
  tooltipLayer: 'oj-tooltip-layer',
  menuItem: 'dropdown-item d-flex align-items-center gap-2',
  menuItemDanger: 'text-danger',
  menuIndicator: 'oj-menu-indicator',
  menuLabel: 'dropdown-header',
  /** A combobox's list: at least as wide as its input. */
  comboboxPopup: 'oj-combobox-pop',
  /** Hidden by app.css while there are matches (Base UI keeps the element). */
  comboboxEmpty: 'dropdown-item-text text-body-secondary oj-combobox-empty',
  selectTrigger: 'form-select w-auto text-start',
  selectSmall: 'form-select-sm',
  selectContent: 'dropdown-menu show position-static shadow oj-pop',
  tooltip: 'oj-tooltip',
  dialogOverlay: 'oj-dialog-backdrop',
  dialog: 'oj-dialog card shadow-lg',
  dialogBody: 'card-body',
  dialogTitle: 'h5',
  dialogActions: 'd-flex justify-content-end gap-2 mt-4',
  tabList: 'nav nav-tabs card-header-tabs oj-tabs',
  tabListWrap: 'card-header',
  tab: 'nav-link',
};

export const code = {
  /** Container of Shiki's output; also referenced by the Markdown pipeline. */
  code: 'oj-code',
  numbered: 'oj-code-numbered',
  /** Long content scrolls inside the block instead of stretching the page. */
  scroll: 'oj-code-scroll',
  /** `<CodeInput>` and `<MarkdownInput>`: the editor takes the textarea's place, in the same box. */
  editor: 'oj-editor',
  editorReady: 'oj-editor oj-editor-ready',
  editorHost: 'oj-editor-host',
  fileLink: 'btn btn-link btn-sm p-0 mt-1',
};

export const shell = {
  page: 'd-flex flex-column min-vh-100',
  header: 'navbar navbar-expand bg-body-tertiary border-bottom py-1',
  nav: 'd-flex flex-wrap align-items-center column-gap-3',
  brand: 'navbar-brand fw-semibold me-2',
  navLinks: 'navbar-nav flex-wrap flex-grow-1',
  navLink: 'nav-link',
  navLinkActive: 'nav-link active fw-semibold',
  navEnd: 'navbar-nav flex-wrap align-items-center gap-1',
  main: 'flex-grow-1 py-4',
  footer: 'border-top py-3 text-center small text-body-secondary',
  errorPage: 'container text-center py-5 oj-measure-form',
};

export const prose = 'oj-prose';

export const pdf = {
  viewer: 'oj-pdf',
  page: 'oj-pdf-page',
};
