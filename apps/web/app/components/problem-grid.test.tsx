// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderPage } from '~/testing/render';
import { rulesOf } from '~/testing/styles';
import { ProblemGrid } from './problem-grid';
import * as css from './problem-grid.css';

const open = (props: { last: number; solved?: number[]; tried?: number[] }) =>
  renderPage(() => <ProblemGrid solved={[]} tried={[]} {...props} />);

const cells = () => within(screen.getByRole('list', { name: 'Problems' })).getAllByRole('listitem');

describe('ProblemGrid', () => {
  it('shows every number from 1 to the last, in order', async () => {
    await open({ last: 12 });
    expect(cells().map((cell) => cell.textContent)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
    ]);
  });

  it('links solved and tried problems to their pages', async () => {
    await open({ last: 5, solved: [2], tried: [4] });
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/problems/2',
      '/problems/4',
    ]);
  });

  it('names each link with its status, so colour is not the only sign', async () => {
    await open({ last: 5, solved: [2], tried: [4] });
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('aria-label'))).toEqual([
      'Problem 2, solved',
      'Problem 4, tried',
    ]);
  });

  it('leaves untouched numbers as plain text', async () => {
    await open({ last: 5, solved: [2], tried: [4] });
    expect(within(cells()[2] as HTMLElement).queryByRole('link')).toBeNull();
  });

  it('tints solved and tried cells differently', async () => {
    await open({ last: 5, solved: [2], tried: [4] });
    const [solved, tried] = screen.getAllByRole('link');
    expect([solved?.className, tried?.className]).toEqual([css.cell.solved, css.cell.tried]);
  });

  it('underlines under the pointer only what is a link', () => {
    const underlined = (cell: string) => rulesOf(cell).some(({ selector }) => selector.endsWith(':hover'));
    expect([css.cell.solved, css.cell.tried, css.cell.untouched].map(underlined)).toEqual([true, true, false]);
  });

  it('explains the colours in a legend', async () => {
    await open({ last: 1 });
    expect([screen.getByText('Solved'), screen.getByText('Tried, unsolved')]).toHaveLength(2);
  });
});
