// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import * as table from '../ui/data-table.css';

/** Controls in a row line up: a button beside a field, a select beside a pager. */
const heightOf = (classes: string) => {
  const element = document.createElement('div');
  element.className = classes;
  document.body.append(element);
  return getComputedStyle(element).height;
};

describe('control heights', () => {
  it.each([
    ['a pager link', table.pagerLink],
    ['a pager without a page', table.pagerOff],
  ])('%s is as tall as every sm control', (_, classes) => {
    expect(heightOf(classes)).toBe('30px');
  });
});
