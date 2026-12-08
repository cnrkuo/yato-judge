// @vitest-environment jsdom

import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import Board from './board';

const api = vi.hoisted(() => ({ board: { get: vi.fn(), join: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

describe('Board', () => {
  it('names a problem whose title is withheld from the viewer', async () => {
    api.board.get.mockResolvedValue({
      id: 1,
      title: 'Class',
      startAt: '2026-01-01T00:00:00Z',
      endAt: '2026-02-01T00:00:00Z',
      owner: { id: 2, username: 'teacher' },
      announce: '',
      allowJoin: false,
      canManage: false,
      canJoin: false,
      problems: [{ problemId: 7, title: null, note: '' }],
      rows: [{ user: { id: 3, username: 'ann' }, cells: [{ verdict: null, score: 0 }], score: 0, accepted: 0 }],
    });
    const props = { loaderData: { id: 1, announce: '' } } as unknown as ComponentProps<typeof Board>;
    await renderPage(() => <Board {...props} />);
    await userEvent.hover(await screen.findByRole('link', { name: '7' }));
    expect(await screen.findByRole('tooltip')).toHaveProperty('textContent', 'Hidden problem');
  });
});
