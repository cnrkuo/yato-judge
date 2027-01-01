// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import * as table from '../ui/data-table.css';
import * as layout from '../ui/layout.css';

/**
 * A wide table scrolls sideways inside its card; it never squeezes a row
 * into several lines.
 */

const style = (selector: string) => {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Nothing matches ${selector}`);
  return getComputedStyle(element);
};

describe('table cells', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <table class="${table.root}">
        <thead><tr><th><div class="${layout.cluster}">Name</div></th></tr></thead>
        <tbody><tr><td><div class="${layout.cluster}"><a href="/1">A title</a> <b>tag</b></div></td></tr></tbody>
      </table>
      <div class="${layout.cluster}" id="elsewhere"></div>`;
  });

  it('keep head cells on one line', () => {
    expect(style('th').whiteSpace).toBe('nowrap');
  });

  it('keep body cells on one line', () => {
    expect(style('td').whiteSpace).toBe('nowrap');
  });

  it('keep a row of badges inside a cell on one line, though it wraps elsewhere', () => {
    expect([style('th div').flexWrap, style('td div').flexWrap, style('#elsewhere').flexWrap]).toEqual([
      'nowrap',
      'nowrap',
      'wrap',
    ]);
  });

  it('underline no link: one that fills a cell is a title, not a word in a sentence', () => {
    expect(style('td a').textDecoration).toBe('none');
  });
});
