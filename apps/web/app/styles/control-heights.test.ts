// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { button } from '../ui/button';
import { controlLink } from '../ui/button.css';
import * as table from '../ui/data-table.css';
import * as form from '../ui/form.css';
import * as select from '../ui/overlays/select.css';

/** Controls in a row line up: a button beside a field, a select beside a pager. */
const heightOf = (classes: string) => {
  const element = document.createElement('div');
  element.className = classes;
  document.body.append(element);
  return getComputedStyle(element).height;
};

describe('control heights', () => {
  it.each([
    ['a primary button', button()],
    ['a secondary button', button({ variant: 'secondary' })],
    ['a link among buttons', controlLink],
    ['a text field', form.input],
    ['a select', form.select],
    ['a toolbar select', select.trigger],
  ])('%s is as tall as every md control', (_, classes) => {
    expect(heightOf(classes)).toBe('36px');
  });

  it.each([
    ['a small button', button({ size: 'sm' })],
    ['a small danger button', button({ variant: 'danger', size: 'sm' })],
    ['a small select', `${form.select} ${form.selectSm}`],
    ['a small toolbar select', `${select.trigger} ${select.small}`],
    ['a pager link', table.pagerLink],
    ['a pager without a page', table.pagerOff],
  ])('%s is as tall as every sm control', (_, classes) => {
    expect(heightOf(classes)).toBe('30px');
  });
});
