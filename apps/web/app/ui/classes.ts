import { button } from './button';
import * as buttonStyles from './button.css';
import * as card from './card.css';
import * as dataTable from './data-table.css';
import * as form from './form.css';
import * as layout from './layout.css';
import * as page from './page.css';
import * as text from './text.css';
import * as tone from './tone.css';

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

export const css = {
  container: layout.container,
  grow: layout.grow,
  button,
  /** A link in a row of md controls: link text, centred on the controls' height. */
  controlLink: buttonStyles.controlLink,
  list: card.list,
  listItem: card.listItem,
  pageTitle: page.title,
  avatar: page.avatar,
  /** A tinted block or table cell with matching text. */
  toneFill: tone.fill,
  notice: tone.notice,
  muted: text.muted,
  small: text.small,
  nowrap: text.nowrap,
  truncate: text.truncate,
  preWrap: text.preWrap,
  select: form.select,
  /** Refines `select` to the sm control size, for a select inside a table row. */
  selectSm: form.selectSm,
  inputWidth: form.inputWidth,
  monoInput: form.monoInput,
};

/** What a scoreboard's own cells use of the table's styles. */
export const table = {
  scoreCell: dataTable.scoreCell,
  scoreCellSub: dataTable.scoreCellSub,
  scoreLink: dataTable.scoreLink,
};
