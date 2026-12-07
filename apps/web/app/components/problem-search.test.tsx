// @vitest-environment jsdom

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessLevel } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { ProblemSearch } from './problem-search';

const api = vi.hoisted(() => ({ problem: { find: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

const found = (id: number, title: string) => ({ id, title, contentAccess: AccessLevel.OPEN, tags: [], shared: 0 });

function search(text: string) {
  const onAdd = vi.fn();
  return { onAdd, rendered: renderPage(() => <ProblemSearch text={text} onAdd={onAdd} />) };
}

const box = () => screen.getByRole('combobox', { name: 'Find a problem to add' });
const slot = () => screen.getByRole('combobox', { name: 'Slot to add the problem to' }) as HTMLSelectElement;

beforeEach(() => {
  api.problem.find.mockReset().mockResolvedValue([]);
});

describe('ProblemSearch', () => {
  it("offers the contest's slots and the next free one, which it starts on", async () => {
    await search('A 12\nB 15').rendered;
    expect({
      options: [...slot().options].map((option) => option.textContent),
      chosen: slot().value,
    }).toEqual({ options: ['pA', 'pB', 'pC (new)'], chosen: 'C' });
  });

  it('searches for what is typed, leaving out problems already in the contest', async () => {
    api.problem.find.mockResolvedValue([found(12, 'Sum'), found(30, 'Sum of digits')]);
    await search('A 12').rendered;
    await userEvent.type(box(), 'sum');
    expect(await screen.findByRole('option', { name: /Sum of digits/ })).toBeTruthy();
    expect([api.problem.find.mock.calls.at(-1)?.[0], screen.queryByRole('option', { name: /^#12/ })]).toEqual([
      { query: 'sum' },
      null,
    ]);
  });

  it('adds a picked problem to the chosen slot and clears the box', async () => {
    api.problem.find.mockResolvedValue([found(30, 'Sum of digits')]);
    const { onAdd, rendered } = search('A 12');
    await rendered;
    await userEvent.type(box(), 'sum');
    await userEvent.click(await screen.findByRole('option', { name: /Sum of digits/ }));
    expect([onAdd.mock.calls, (box() as HTMLInputElement).value]).toEqual([[['B', 30]], '']);
  });

  it("suggests problems like the chosen slot's when nothing is typed", async () => {
    await search('A 12\nA 13').rendered;
    await userEvent.selectOptions(slot(), 'A');
    await waitFor(() => expect(api.problem.find.mock.calls.at(-1)?.[0]).toEqual({ like: [12, 13] }));
  });

  it('says when nothing matches', async () => {
    await search('').rendered;
    await userEvent.type(box(), 'zzz');
    expect(await screen.findByText('No problems match.')).toBeTruthy();
  });
});
