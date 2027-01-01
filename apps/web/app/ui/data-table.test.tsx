// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderPage } from '~/testing/render';
import { css } from './classes';
import { type Column, DataTable, Pager } from './data-table';
import * as tableCss from './data-table.css';

interface Row {
  id: number;
  name: string;
  score: number;
}

const rows: Row[] = [
  { id: 1, name: 'bob', score: 20 },
  { id: 2, name: 'alice', score: 90 },
  { id: 3, name: 'carol', score: 50 },
];

const columns: Column<Row>[] = [
  { id: 'id', header: '#', fixed: true, cell: (r) => r.id },
  { id: 'name', header: 'Name', sortValue: (r) => r.name, cell: (r) => r.name },
  { id: 'score', header: 'Score', sortValue: (r) => r.score, descFirst: true, cell: (r) => r.score },
  { id: 'secret', header: 'Secret', hidden: true, cell: () => 'shh' },
];

/** The first column of every body row, top to bottom. */
const order = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0]?.textContent);

const table = (props: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) =>
  renderPage(() => <DataTable data={rows} columns={columns} rowKey={(r) => r.id} empty="Nothing here" {...props} />);

describe('DataTable', () => {
  it('keeps the given order until a column is sorted', async () => {
    await table();
    expect(order()).toEqual(['1', '2', '3']);
  });

  it('sorts ascending on the first click and descending on the second', async () => {
    await table();
    const name = screen.getByRole('button', { name: /Name/ });
    await userEvent.click(name);
    const ascending = order();
    await userEvent.click(name);
    expect([ascending, order()]).toEqual([
      ['2', '1', '3'],
      ['3', '1', '2'],
    ]);
  });

  it('sorts scores and counts descending first', async () => {
    await table();
    await userEvent.click(screen.getByRole('button', { name: /Score/ }));
    expect(order()).toEqual(['2', '3', '1']);
  });

  it('tells assistive technology how a column is sorted', async () => {
    await table();
    await userEvent.click(screen.getByRole('button', { name: /Score/ }));
    expect(screen.getByRole('columnheader', { name: /Score/ }).getAttribute('aria-sort')).toBe('descending');
  });

  it('offers no sorting on a column without a sort value', async () => {
    await table();
    expect(within(screen.getByRole('columnheader', { name: '#' })).queryByRole('button')).toBeNull();
  });

  it('starts hidden columns hidden, and the column menu shows them', async () => {
    await table({ columnMenu: true });
    const before = screen.queryByRole('columnheader', { name: 'Secret' });
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Secret' }));
    expect([before, screen.getByRole('columnheader', { name: 'Secret' })]).toEqual([null, expect.anything()]);
  });

  it('keeps identifying columns out of the column menu', async () => {
    await table({ columnMenu: true });
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }));
    const items = (await screen.findAllByRole('menuitemcheckbox')).map((item) => item.textContent ?? '');
    expect({ count: items.length, fixed: items.filter((text) => text.includes('#')) }).toEqual({ count: 3, fixed: [] });
  });

  it('shows the empty state instead of a table without rows', async () => {
    await table({ data: [] });
    expect([screen.queryByRole('table'), screen.getByText('Nothing here')]).toEqual([null, expect.anything()]);
  });

  it('sets the cells of a right-aligned column as numbers', async () => {
    await table({ columns: [{ id: 'score', header: 'Score', align: 'right', cell: (r) => r.score }] });
    const classes = tableCss.kind.numeric.split(' ');
    expect(screen.getAllByRole('cell').every((td) => classes.every((name) => td.classList.contains(name)))).toBe(true);
  });

  it('sets the cells of an id column in faint mono', async () => {
    await table({ columns: [{ id: 'id', header: '#', kind: 'id', cell: (r) => r.id }] });
    const classes = tableCss.kind.id.split(' ');
    expect(screen.getAllByRole('cell').every((td) => classes.every((name) => td.classList.contains(name)))).toBe(true);
  });

  it('gives the cells of a text column no kind style', async () => {
    await table({ columns: [{ id: 'name', header: 'Name', cell: (r) => r.name }] });
    const classes = [...tableCss.kind.numeric.split(' '), ...tableCss.kind.id.split(' ')];
    expect(screen.getAllByRole('cell').some((td) => classes.some((name) => td.classList.contains(name)))).toBe(false);
  });

  it('gives a highlighted row only the own-row style', async () => {
    await table({ highlight: (r) => r.id === 2 });
    const own = screen.getAllByRole('row').find((tr) => within(tr).queryByText('alice') !== null);
    expect(own?.className.trim()).toBe(tableCss.rowHighlight);
  });

  it('puts a cellClass on a chip inside the cell, not on the cell', async () => {
    const chip = css.toneFill.success;
    await table({ columns: [{ id: 'score', header: 'Score', cell: (r) => r.score, cellClass: () => chip }] });
    const cell = screen.getAllByRole('cell')[0] as HTMLElement;
    const classes = chip.split(' ');
    expect(classes.every((name) => cell.firstElementChild?.classList.contains(name))).toBe(true);
    expect(classes.some((name) => cell.classList.contains(name))).toBe(false);
  });
});

describe('Pager', () => {
  const pager = (url: string, props: Partial<Parameters<typeof Pager>[0]> = {}) =>
    renderPage(() => <Pager page={2} pageSize={20} total={45} {...props} />, { url });

  it('says which rows are shown, of how many', async () => {
    await pager('/?page=2');
    expect(screen.getByText('21–40 of 45')).toBeTruthy();
  });

  it('links to the pages either side, keeping the other parameters', async () => {
    await pager('/?q=sum&page=2');
    expect([
      screen.getByRole('link', { name: /Previous/ }).getAttribute('href'),
      screen.getByRole('link', { name: /Next/ }).getAttribute('href'),
    ]).toEqual(['/?q=sum&page=1', '/?q=sum&page=3']);
  });

  it('has no link past the first or the last page', async () => {
    await pager('/', { page: 1, total: 15 });
    expect(screen.queryAllByRole('link')).toEqual([]);
  });

  it('shows an empty list as 0–0 of 0 on page 1 of 1', async () => {
    await pager('/', { page: 1, total: 0 });
    expect([screen.getByText('0–0 of 0'), screen.getByText('Page 1 of 1')]).toHaveLength(2);
  });

  it('the per-page select sits with the pager, after the count', async () => {
    await pager('/?page=2', { sizes: true });
    const footer = screen.getByRole('navigation', { name: 'Pagination' });
    const [count, group] = Array.from(footer.children);
    expect({
      count: count?.textContent,
      groupHasSelect: within(group as HTMLElement).queryByRole('combobox') !== null,
      groupHasPager: within(group as HTMLElement).queryAllByRole('link').length,
      children: footer.children.length,
    }).toEqual({ count: '21–40 of 45', groupHasSelect: true, groupHasPager: 2, children: 2 });
  });
});
