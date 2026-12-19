import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action, loader } from './board-edit';

const api = vi.hoisted(() => ({ board: { get: vi.fn(), update: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const open = () =>
  loader({
    request: new Request('http://judge.test/scoreboards/2/edit'),
    params: { id: '2' },
  } as unknown as Parameters<typeof loader>[0]).catch((thrown: unknown) => thrown);

const board = {
  id: 2,
  title: 'Training',
  announce: '',
  startAt: '2026-12-01T00:00:00.000Z',
  endAt: '2026-12-31T00:00:00.000Z',
  allowJoin: true,
  canManage: true,
  rows: [{ user: { id: 9, username: 'zoe' } }, { user: { id: 3, username: 'ann' } }],
  problems: [
    { problemId: 12, note: 'warm-up' },
    { problemId: 15, note: '' },
  ],
};

beforeEach(() => {
  api.board.get.mockReset();
  api.board.update.mockReset();
});

describe('scoreboard editor loader', () => {
  it('writes the members as the form takes them: usernames, problems one per line with their notes', async () => {
    api.board.get.mockResolvedValue(board);
    expect(await open()).toMatchObject({ users: 'ann, zoe', problems: '12 warm-up\n15' });
  });

  it('turns away those who may not manage the scoreboard', async () => {
    api.board.get.mockResolvedValue({ ...board, canManage: false });
    expect(((await open()) as Response).status).toBe(403);
  });
});

describe('scoreboard editor action', () => {
  it('shows a form it cannot read without saving', async () => {
    const result = await action({
      request: new Request('http://judge.test/scoreboards/2/edit', {
        method: 'POST',
        body: new URLSearchParams({ startAt: '2026-12-01T00:00', endAt: '2026-12-31T00:00', users: 'bad!' }),
      }),
      params: { id: '2' },
    } as unknown as Parameters<typeof action>[0]);
    expect([result, api.board.update.mock.calls.length]).toEqual([
      { ok: false, error: 'Users must be listed by username' },
      0,
    ]);
  });
});

describe('scoreboard editor action, saving', () => {
  it('updates this scoreboard and confirms', async () => {
    api.board.update.mockResolvedValue({ ok: true });
    const result = await action({
      request: new Request('http://judge.test/scoreboards/2/edit', {
        method: 'POST',
        body: new URLSearchParams({
          title: 'Training',
          startAt: '2026-12-01T00:00',
          endAt: '2026-12-31T00:00',
          users: 'ann, bob',
        }),
      }),
      params: { id: '2' },
    } as unknown as Parameters<typeof action>[0]);
    expect([api.board.update.mock.calls[0]?.[0], result]).toEqual([
      expect.objectContaining({ id: 2, title: 'Training', usernames: ['ann', 'bob'] }),
      { ok: true, data: { ok: true }, message: 'Scoreboard saved.' },
    ]);
  });
});
