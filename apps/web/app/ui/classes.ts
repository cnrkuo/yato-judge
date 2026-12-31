/**
 * Every class name the interface uses, in one place: UnoCSS utilities, whose
 * colours, fonts and corners uno.config.ts maps onto the palette variables
 * in `styles/app.css`, and the `oj-*` classes app.css defines for what
 * utilities express badly.
 *
 * Components in `ui/` read from here, and pages only use those components,
 * so a visual decision (say, how a secondary button looks) is made once.
 *
 * UnoCSS writes CSS only for the names it finds in this file's text, so
 * every name is written out whole, never assembled (`items-${align}`). It
 * also orders utilities of one kind alphabetically, not as a class
 * attribute lists them: a value that refines another on the same element
 * (a narrower select, a smaller type size) marks its utilities `!` to win.
 */

/** A status colour; `neutral` is a hairline. */
export type Tone = 'neutral' | 'success' | 'danger' | 'warning' | 'info';

/** Kinds of verdict; each has its own colour (see `--oj-verdict-*` in app.css). */
export type VerdictKind =
  'accepted' | 'presentation' | 'wrong' | 'limit' | 'output' | 'runtime' | 'compile' | 'restricted' | 'neutral';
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
const gapClass: Record<Gap, string> = { xs: 'gap-1', sm: 'gap-2', md: 'gap-4', lg: 'gap-6', xl: 'gap-12' };
type Align = 'start' | 'center' | 'end';
const alignClass: Record<Align, string> = { start: 'items-start', center: 'items-center', end: 'items-end' };
type Justify = 'start' | 'between' | 'end';
const justifyClass: Record<Justify, string> = {
  start: 'justify-start',
  between: 'justify-between',
  end: 'justify-end',
};
type Columns = 2 | 3 | 'tiles';
const gridClass: Record<Columns, string> = {
  2: 'oj-grid oj-grid-2',
  3: 'oj-grid oj-grid-3',
  tiles: 'oj-grid oj-grid-tiles',
};
type Aside = 'narrow' | 'wide' | 'half';
const splitClass: Record<Aside, string> = {
  narrow: 'oj-split oj-split-narrow',
  wide: 'oj-split oj-split-wide',
  half: 'oj-split oj-split-half',
};

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'link';
const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-control leading-[1.5] whitespace-nowrap no-underline cursor-pointer select-none disabled:opacity-65 disabled:pointer-events-none';
/**
 * One height per size, shared by every control: buttons, inputs, selects,
 * menu triggers and the file picker. md sits in forms, page headers and
 * toolbars; sm in table rows and the listing footer. The text is centred
 * by the box, so no vertical padding.
 */
const control = { md: 'h-[2.25rem] px-[0.75rem] py-0', sm: 'h-[1.875rem] px-2 py-0' };
/** Control size and type size; a button drawn as a link keeps the type size but has no box. */
const buttonSize = { md: `${control.md} text-[1rem]`, sm: `${control.sm} text-[0.875rem]` };
const linkSize = { md: 'text-[1rem]', sm: 'text-[0.875rem]' };
const buttonVariant: Record<ButtonVariant, string> = {
  primary: 'border border-ink bg-ink text-on-ink hover:bg-ink-hover hover:border-ink-hover hover:no-underline',
  secondary:
    'border border-control bg-transparent text-body hover:bg-hover hover:text-strong hover:no-underline aria-[current=page]:bg-hover aria-[current=page]:text-strong',
  // A grey border: the danger tone's own would not reach 3 : 1.
  danger: 'border border-control bg-transparent text-danger hover:bg-danger-bg',
  link: 'text-link hover:text-link-hover hover:underline',
};

/** The input look: also the Base UI select trigger's, which sizes to its content. */
const inputLook = 'block w-full text-[1rem] leading-[1.5] bg-page text-body border border-control rounded-control';
const input = `${inputLook} ${control.md}`;
const popup =
  'min-w-[11rem] max-h-[20rem] overflow-y-auto py-2 bg-raised border border-line rounded-panel shadow-[0_0.5rem_1rem_var(--oj-shadow)]';
/** A native popover's panel: the popup look, placed by `oj-popover` in app.css. */
const popoverPanel =
  'oj-popover min-w-[12rem] py-2 bg-raised text-body border border-line rounded-panel shadow-[0_0.5rem_1rem_var(--oj-shadow)]';
/**
 * A header nav item: a row in the phone menu, plain text in the bar from 768px.
 */
const navItem = 'flex items-center h-[2.25rem] px-4 md:px-2 whitespace-nowrap hover:no-underline';

export const css = {
  control,
  container: 'oj-container',

  // ---- layout
  stack: ({ gap = 'md' }: { gap?: Gap } = {}) => `flex flex-col oj-min0 ${gapClass[gap]}`,
  cluster: ({
    gap = 'sm',
    align = 'center',
    justify = 'start',
  }: {
    gap?: Gap;
    align?: Align;
    justify?: Justify;
  } = {}) => `flex flex-wrap oj-min0 ${gapClass[gap]} ${alignClass[align]} ${justifyClass[justify]}`,
  grid: ({ columns = 2 }: { columns?: Columns } = {}) => gridClass[columns],
  split: ({ aside = 'narrow' }: { aside?: Aside } = {}) => splitClass[aside],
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
  } = {}) =>
    `${buttonBase} ${(variant === 'link' ? linkSize : buttonSize)[size]} ${buttonVariant[variant]}${block ? ' w-full' : ''}`,
  spinner: 'inline-block size-[1em] rounded-full border-2 border-current border-r-transparent animate-spin',

  // ---- card
  card: 'flex flex-col min-w-0 bg-panel border border-line rounded-panel [overflow-wrap:break-word]',
  /** Clips an edge-to-edge table to the card's rounded corners. */
  cardFlush:
    'flex flex-col min-w-0 bg-panel border border-line rounded-panel [overflow-wrap:break-word] overflow-hidden',
  cardHeader: 'px-4 py-2 bg-head border-b border-line',
  cardTitle: 'm-0 text-[1rem] font-medium leading-[1.5] text-strong',
  cardBody: 'p-4',
  cardSection: 'p-4 border-t border-line',
  cardFooter: 'px-4 py-2 bg-head border-t border-line',

  // ---- disclosure (native <details>)
  disclosure: 'oj-disclosure',
  disclosureSummary: 'oj-disclosure-summary',
  disclosureRow: 'oj-disclosure-row',
  disclosureBody: 'oj-disclosure-body',

  // ---- settings rows, form footer
  settingsList: 'list-none m-0 p-0',
  /** Text left, control right and centred; stacked below 576px. */
  settingRow:
    'flex flex-col sm:flex-row sm:items-center sm:justify-between gap-x-4 gap-y-2 px-4 py-2 border-b border-line last:border-b-0',
  settingText: 'min-w-0',
  settingTitle: 'font-medium text-strong',
  settingDescription: 'mt-0.5 text-[0.875rem] text-muted',
  settingControl: 'shrink-0',
  /** The row of a form's actions, bottom-left. */
  formFooter: 'flex flex-wrap items-center gap-2 mt-4',
  /** Sticks to the card's bottom edge while its form scrolls; spans the card's padding. */
  formFooterSticky:
    'sticky bottom-0 flex flex-wrap items-center gap-2 mt-4 -mx-4 -mb-4 px-4 py-2 bg-panel border-t border-line rounded-b-panel',
  /** The footer's last group (a Submit at the right): at the end of the row from 768px, after the rest below. */
  formFooterEnd: 'flex flex-wrap items-center gap-2 md:ms-auto',

  // ---- page header
  pageHeader: 'mb-6',
  /** A page header beside an image (a profile's avatar), which sets the spacing below. */
  pageHeaderTight: 'mb-2',
  /** Title and meta, then the actions top-aligned beside them; under 768px the actions wrap below. */
  pageHeaderRow: 'flex flex-wrap justify-between items-start gap-4',
  pageHeaderText: 'w-full md:w-auto md:flex-1 min-w-0',
  /** Sub-view tabs under the header, on a rule that the current tab opens onto the page. */
  pageHeaderTabs: 'mt-4 border-b border-rule [&>nav]:-mb-px',
  /** A bar above the page header that places the page in a larger context (a contest). */
  contestBar:
    'flex flex-col md:flex-row md:items-stretch md:justify-between gap-x-4 px-4 mb-6 bg-head border border-line rounded-panel',
  contestBarName: 'flex items-center gap-4 min-w-0 py-2',
  contestBarTitle: 'min-w-0 truncate font-medium text-strong',
  contestClock: 'shrink-0 tabular-nums text-[0.875rem] text-muted whitespace-nowrap',
  /** Scrolls sideways inside the bar when the tabs do not fit, which would clip an outer focus ring: the tabs' ring is drawn inside. */
  contestBarTabs:
    'flex self-end min-w-0 max-w-full -mb-px overflow-x-auto [scrollbar-width:thin] [&_a:focus-visible]:[outline-offset:-2px]',
  pageTitle: 'm-0 text-[2rem] font-medium leading-[1.2] text-strong',
  pageMeta: 'mt-1 text-[0.875rem] text-muted',

  // ---- forms
  field: 'block mb-0',
  fieldLabel: 'block mb-2 text-body',
  /** A fieldset's legend, sized like a field label. */
  groupLabel: 'block mb-2 text-body text-[1rem]',
  fieldHint: 'block mt-1 text-[0.875em] text-faint',
  input,
  /** A textarea has the input look but grows with its rows. */
  textarea: `${inputLook} px-[0.75rem] py-1.5`,
  select: `${input} oj-select`,
  /** Refines `select` to the sm control size, for a select inside a table row. */
  selectSm: '!h-[1.875rem] !pl-2 !text-[0.875rem]',
  /** A slider's label row: the label, and the value it reads as at the far end. */
  sliderLabel: 'flex items-baseline justify-between gap-4 mb-2 text-body',
  sliderValue: 'tabular-nums text-strong',
  slider: 'block w-full m-0 accent-ink cursor-pointer',
  check: 'flex items-start gap-2',
  checkInput: 'oj-check mt-[0.25em] shrink-0',
  checkLabel: 'min-w-0',
  switch: 'flex items-start gap-2',
  switchInput: 'oj-switch mt-[0.25em] shrink-0',
  /** A link in a row of md controls (a toolbar's Clear): link text, centred on the controls' height. */
  controlLink: 'inline-flex items-center h-[2.25rem] text-link whitespace-nowrap hover:text-link-hover hover:underline',
  /**
   * Controls that should not stretch (filters, short numbers). `auto` fits
   * the content, but never beyond its container (long option labels on a phone).
   */
  inputWidth: { xs: 'oj-w-xs', sm: 'oj-w-sm', md: 'oj-w-md', auto: '!w-auto max-w-full' },
  monoInput: 'font-mono !text-[0.875rem]',

  // ---- tones
  /** Coloured text only — for values inside tables. */
  toneText: {
    neutral: 'font-semibold text-muted',
    success: 'font-semibold text-success',
    danger: 'font-semibold text-danger',
    warning: 'font-semibold text-warning',
    info: 'font-semibold text-info',
  } satisfies Record<Tone, string>,
  /** Tinted block or table cell with matching text. */
  toneFill: {
    neutral: 'bg-raised text-body',
    success: 'bg-success-bg text-success',
    danger: 'bg-danger-bg text-danger',
    warning: 'bg-warning-bg text-warning',
    info: 'bg-info-bg text-info',
  } satisfies Record<Tone, string>,
  alert: {
    neutral: 'block border rounded-panel px-4 py-2 bg-raised text-body border-line',
    success: 'block border rounded-panel px-4 py-2 bg-success-bg text-success border-success-line',
    danger: 'block border rounded-panel px-4 py-2 bg-danger-bg text-danger border-danger-line',
    warning: 'block border rounded-panel px-4 py-2 bg-warning-bg text-warning border-warning-line',
    info: 'block border rounded-panel px-4 py-2 bg-info-bg text-info border-info-line',
  } satisfies Record<Tone, string>,
  /** A small square tag. */
  badge: {
    neutral:
      'inline-block rounded-control border px-[0.5em] py-[0.25em] text-[0.75em] font-medium leading-none whitespace-nowrap bg-head text-muted border-rule',
    success:
      'inline-block rounded-control border px-[0.5em] py-[0.25em] text-[0.75em] font-medium leading-none whitespace-nowrap bg-success-bg text-success border-success-line',
    danger:
      'inline-block rounded-control border px-[0.5em] py-[0.25em] text-[0.75em] font-medium leading-none whitespace-nowrap bg-danger-bg text-danger border-danger-line',
    warning:
      'inline-block rounded-control border px-[0.5em] py-[0.25em] text-[0.75em] font-medium leading-none whitespace-nowrap bg-warning-bg text-warning border-warning-line',
    info: 'inline-block rounded-control border px-[0.5em] py-[0.25em] text-[0.75em] font-medium leading-none whitespace-nowrap bg-info-bg text-info border-info-line',
  } satisfies Record<Tone, string>,
  /** A badge the reader has switched on: blue, whatever its tone. */
  badgeActive:
    'inline-block rounded-control border px-[0.5em] py-[0.25em] text-[0.75em] font-medium leading-none whitespace-nowrap bg-ink text-on-ink border-ink',
  notice: 'block border rounded-panel px-4 py-4',
  /** Verdict text, in its kind's colour. */
  verdictText: {
    accepted: 'font-semibold text-verdict-accepted',
    presentation: 'font-semibold text-verdict-presentation',
    wrong: 'font-semibold text-verdict-wrong',
    limit: 'font-semibold text-verdict-limit',
    output: 'font-semibold text-verdict-output',
    runtime: 'font-semibold text-verdict-runtime',
    compile: 'font-semibold text-verdict-compile',
    restricted: 'font-semibold text-verdict-restricted',
    neutral: 'font-semibold text-verdict-neutral',
  } satisfies Record<VerdictKind, string>,

  // ---- data display
  stat: 'bg-panel border border-line rounded-panel px-4 py-2',
  /** A "Details" card: label on the left, value on the right, a rule between rows. */
  details: 'mb-0',
  detailsRow: 'oj-details-row',
  detailsLabel: 'font-normal text-muted',
  detailsValue: 'm-0 text-end',
  statLabel: 'text-[0.875em] text-muted',
  statValue: 'm-0 text-[1.25rem] font-semibold text-strong',
  empty: 'm-0 py-12 text-center text-muted',
  /** A profile's grid of problem numbers: 5, 10 or 20 to a row, by width. */
  problemGrid: 'oj-problem-grid list-none m-0 p-0',
  /** One number in the grid, tinted by the user's standing on that problem. */
  problemCell: {
    solved: 'oj-problem-cell bg-success-bg text-success',
    tried: 'oj-problem-cell bg-warning-bg text-warning',
    untouched: 'oj-problem-cell text-faint',
  },
  /** The colour key above the grid. */
  problemSwatch: {
    solved: 'oj-problem-swatch bg-success-bg border border-success-line',
    tried: 'oj-problem-swatch bg-warning-bg border border-warning-line',
  },
  list: 'list-none m-0 p-0',
  listItem: 'flex items-center gap-4 px-4 py-2 border-b border-line last:border-b-0',
  avatar: 'oj-avatar',

  // ---- text helpers
  muted: 'text-muted',
  small: 'text-[0.875em]',
  nowrap: 'whitespace-nowrap',
  /** Shown only from the `md` breakpoint up, and only below it. */
  wideOnly: 'hidden md:inline',
  narrowOnly: 'md:hidden',
  /** Numbers and IDs: the text face, every digit the same width. Mono is for code. */
  mono: 'tabular-nums',
  truncate: 'truncate',
  grow: 'oj-grow',
  preWrap: 'oj-pre-wrap m-0',
  srOnly: 'sr-only',
};

export const table = {
  /** A wide table scrolls inside its card, never the page. */
  scroller: 'overflow-x-auto',
  table: 'oj-table',
  headCell: 'bg-head text-muted text-[0.8125rem] font-semibold uppercase tracking-[0.03em] whitespace-nowrap',
  sortButton:
    'inline-flex items-center gap-1 p-0 border-0 bg-transparent text-inherit [font:inherit] [letter-spacing:inherit] [text-transform:inherit] hover:text-strong',
  sortIcon: { idle: 'opacity-25', active: 'text-link' },
  row: 'hover:bg-hover',
  /** The viewer's own row on a scoreboard. */
  rowHighlight: 'bg-own',
  align: { left: 'text-start', right: 'text-end', center: 'text-center' },
  /** Body cells' figures: digits of one width, in the text face. */
  kind: { text: '', numeric: 'tabular-nums', id: 'tabular-nums' },
  /** Scoreboard cells: fixed width, two short lines. */
  scoreCell: 'oj-score-cell',
  scoreCellSub: 'oj-score-sub',
  /** A scored cell's link to the submission it counts. */
  scoreLink: 'oj-score-link',
  toolbar: 'flex flex-wrap justify-between items-end gap-4 p-4 border-b border-rule',
  /** The count at the left; the per-page select and the pager grouped at the right. */
  footer: 'flex flex-wrap justify-between items-center gap-4 px-4 py-2 border-t border-rule text-[0.875rem] text-muted',
  footerEnd: 'flex flex-wrap items-center gap-4',
  /** Previous / next page: sm-high links, underlined on hover; at either end, plain text. */
  pager: 'inline-flex flex-wrap items-center gap-2',
  pagerLink: 'inline-flex items-center h-[1.875rem] px-2 text-link hover:text-link-hover hover:underline',
  pagerOff: 'inline-flex items-center h-[1.875rem] px-2',
  /** Dims the body while newer data is on its way. */
  stale: 'opacity-50',
};

/**
 * What is raised above the page (ui/overlays/): menus, select lists,
 * tooltips, dialogs, tabs. Most are Base UI's, which handles focus, keyboard
 * and screen readers; the wrappers there give them the kit's look and trim
 * the API down to what the app uses. Each has a file of its own, so a page
 * loads only those it shows.
 *
 * Rule of thumb: controls inside a <form> that must work without JavaScript
 * stay native; Base UI is for toolbars and one-click actions. The header's
 * menus must work without it too, so they are native popovers.
 */
export const overlay = {
  menu: popup,
  /** The positioner around a menu or select list. */
  popLayer: 'oj-pop-layer',
  // The highlight shows where the keyboard is, in place of the focus ring.
  menuItem:
    'flex items-center gap-2 px-4 py-1 text-body cursor-pointer select-none data-[highlighted]:outline-none data-[highlighted]:bg-hover data-[highlighted]:text-strong',
  menuItemDanger: '!text-danger',
  menuIndicator: 'inline-flex w-4 justify-center text-link',
  menuLabel: 'px-4 py-1 text-[0.875rem] text-muted',
  /** Says that a menu or select list did not load: the last line of the control's row, so what is there stays put. */
  loadFailed: 'order-1 w-0 min-w-full text-end text-[0.875rem] text-danger',
  /** A native popover's panel, under the header at the content column's end or start. */
  popover: { end: `${popoverPanel} oj-popover-end`, start: `${popoverPanel} oj-popover-start` },
  /** A popover's entry, link or button: one full-width row. */
  popoverItem:
    'flex items-center w-full h-[2rem] px-4 bg-transparent text-body text-start [font:inherit] whitespace-nowrap cursor-pointer hover:bg-hover hover:text-strong hover:no-underline',
  /** The line between a popover's groups of entries. */
  popoverRule: 'my-2',
  /** The triangle on a button that opens a menu. */
  caret: 'oj-caret',
  /** A name on a trigger: cut short with an ellipsis, so a long one never widens the header. */
  triggerName: 'max-w-[8rem] lg:max-w-[12rem] truncate',
  /** The phone menu: a popover below 768px, the bar's inline nav from there (`oj-nav-menu`). */
  navMenu: `${popoverPanel} oj-popover-end oj-nav-menu`,
  /** The phone menu's trigger, at the end of the bar; hidden from 768px, where the nav is inline. */
  navMenuTrigger: `${css.button({ variant: 'secondary' })} ms-auto md:!hidden`,
  /** The account entries in the phone menu; from 768px the bar shows its own. */
  navMenuAccount: 'md:hidden',
  /** A combobox's list: at least as wide as its input. */
  comboboxPopup: 'oj-combobox-pop',
  /** Hidden by app.css while there are matches (Base UI keeps the element). */
  comboboxEmpty: 'block px-4 py-1 text-muted oj-combobox-empty',
  selectTrigger: `${inputLook} ${control.md} !w-auto oj-select text-start`,
  selectSmall: css.selectSm,
  selectContent: popup,
  tooltip: 'oj-tooltip max-w-[18rem] px-2 py-1 rounded-panel bg-strong text-page text-[0.875rem]',
  dialogOverlay: 'oj-dialog-backdrop',
  dialog: 'oj-dialog bg-raised border border-line rounded-panel shadow-[0_0.5rem_1rem_var(--oj-shadow)]',
  /** A native dialog: centred by the browser's popover defaults, over a `::backdrop` (app.css). */
  dialogPanel:
    'oj-dialog-panel p-0 text-body bg-raised border border-line rounded-panel shadow-[0_0.5rem_1rem_var(--oj-shadow)]',
  dialogHead: 'flex items-start justify-between gap-4 mb-2',
  dialogBody: 'p-4',
  dialogTitle: 'm-0 text-[1.25rem] font-medium text-strong',
  dialogActions: 'flex justify-end gap-2 mt-6',
  /** Folder tabs: the active one is boxed and opens onto the surface below. */
  tabList: 'flex flex-wrap -mb-px',
  tabListWrap: 'px-2 pt-2 bg-head border-b border-line',
  linkTabs: 'flex whitespace-nowrap',
  tab: 'px-4 py-2 border border-transparent rounded-t-control text-muted hover:text-strong hover:no-underline data-[active]:text-strong data-[active]:bg-page data-[active]:border-rule data-[active]:!border-b-page',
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
  /** A file picker drawn as a link or a button: a label around a hidden input, which shows its focus ring. */
  fileLink: `${css.button({ variant: 'link', size: 'sm' })} mt-1 oj-file-button`,
  fileButton: `${css.button({ variant: 'secondary' })} oj-file-button`,
  /** A Markdown code box with its Copy button (components/markdown): the button stays put while the code scrolls. */
  frame: 'oj-code-frame',
  copy: `${css.button({ variant: 'link', size: 'sm' })} absolute top-1.5 right-1.5 px-2 bg-raised border border-line`,
};

/**
 * Samples in a statement: lib/markdown.server turns fenced `input` and
 * `output` blocks into labelled boxes (`box`), an input with its output
 * right after it into a pair (`pair`); components/markdown adds `copy`
 * to each caption once the page has hydrated.
 */
export const sample = {
  pair: 'oj-samples',
  box: 'oj-sample',
  copy: `${css.button({ variant: 'link', size: 'sm' })} normal-case tracking-normal`,
};

export const shell = {
  page: 'flex flex-col min-h-screen',
  header: 'bg-bar border-b border-rule',
  /** One row at every width: the brand, the nav (a Menu below 768px), then the account. */
  bar: 'oj-container flex items-center gap-4 h-[3rem]',
  /** A long site name gives way first, with an ellipsis. */
  brand: 'min-w-0 truncate text-[1.25rem] font-semibold text-strong hover:no-underline',
  navLink: `${navItem} text-muted hover:text-strong`,
  navLinkActive: `${navItem} text-strong font-semibold`,
  /** The user menu, or Log in and Register: from 768px, at the end of the bar. */
  navEnd: 'hidden md:flex items-center gap-2 ms-auto shrink-0',
  main: 'grow py-6',
  footer: 'border-t border-line py-4 text-center text-[0.875em] text-faint',
  /** A footer link to the page on screen: plain strong text, as in the header. */
  footerLinkActive: 'text-strong font-semibold no-underline',
  /**
   * An error's picture and its text: side by side from 768px, the picture on
   * top below that. The text comes first in the page, for screen readers.
   */
  errorPage:
    'flex flex-col-reverse md:flex-row-reverse md:justify-center md:items-center gap-6 md:gap-12 md:min-h-[70vh]',
  errorText: 'flex flex-col items-start gap-4 min-w-0 md:max-w-[24rem] [overflow-wrap:anywhere]',
  errorPicture: 'w-full max-w-[30rem] md:flex-1',
  errorImage: 'block w-full h-auto bg-raised border border-line rounded-panel shadow-[0_0.5rem_1rem_var(--oj-shadow)]',
  errorCredit: 'mt-2 text-[0.875em] text-faint [&_a]:text-inherit',
};

export const prose = 'oj-prose';

export const pdf = {
  viewer: 'oj-pdf',
  page: 'oj-pdf-page',
  /** Holds the place of a page that is not drawn. */
  slot: 'oj-pdf-slot',
};
