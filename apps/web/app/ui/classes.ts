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
 * The styles a page may put on an element of its own. Nearly all of a page is
 * made of the kit's components, which bring their styles themselves; this is
 * for the rest: a link in a toolbar, a field's width, muted text. A style that
 * one page part alone needs goes into a .css.ts file next to that part.
 */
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
