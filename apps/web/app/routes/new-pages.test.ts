import { ORPCError } from '@orpc/client';
import { UserLevel } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action as createBoard, loader as newBoard } from './board-new';
import { action as createContest, loader as newContest } from './contest-new';

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  board: { create: vi.fn() },
  contest: { create: vi.fn() },
}));
vi.mock('~/lib/orpc', () => ({ api }));

/** The "new contest" and "new scoreboard" pages guard themselves the same way. */
const pages = [
  ['new contest', newContest, '/contests/new'],
  ['new scoreboard', newBoard, '/scoreboards/new'],
] as const;

const visit = (loader: (typeof pages)[number][1], path: string) =>
  loader({ request: new Request(`http://judge.test${path}`) } as never).catch((thrown: unknown) => thrown);

beforeEach(() => {
  api.auth.me.mockReset();
  api.board.create.mockReset();
  api.contest.create.mockReset();
});

describe.each(pages)('the %s page', (_, loader, path) => {
  it('sends guests to log in and come back', async () => {
    api.auth.me.mockResolvedValue(null);
    expect(((await visit(loader, path)) as Response).headers.get('Location')).toBe(`/login?next=${path}`);
  });

  it('turns away users who are not administrators', async () => {
    api.auth.me.mockResolvedValue({ id: 1, level: UserLevel.USER });
    expect(((await visit(loader, path)) as Response).status).toBe(403);
  });

  it('offers administrators a default schedule', async () => {
    api.auth.me.mockResolvedValue({ id: 1, level: UserLevel.ADMIN });
    expect(await visit(loader, path)).toMatchObject({ startAt: expect.any(String), endAt: expect.any(String) });
  });
});

describe.each([
  ['new contest', createContest, api.contest.create, '/contests/31', { languages: 'cpp' }],
  ['new scoreboard', createBoard, api.board.create, '/scoreboards/31', {}],
])('the %s form', (_, action, create, address, extra) => {
  const send = (fields: Record<string, string> = {}) =>
    action({
      request: new Request('http://judge.test/new', {
        method: 'POST',
        body: new URLSearchParams({
          title: 'Weekly',
          startAt: '2026-12-01T09:00',
          endAt: '2026-12-01T12:00',
          ...extra,
          ...fields,
        }),
      }),
    } as never);

  it('opens what it created', async () => {
    create.mockResolvedValue({ id: 31 });
    expect(((await send()) as Response).headers.get('Location')).toBe(address);
  });

  it('creates what the form says, with the times read in the site time zone', async () => {
    create.mockResolvedValue({ id: 31 });
    await send();
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      title: 'Weekly',
      startAt: '2026-12-01T01:00:00.000Z',
      endAt: '2026-12-01T04:00:00.000Z',
    });
  });

  it('creates nothing from a form it cannot read', async () => {
    await send({ startAt: 'soon' });
    expect(create).not.toHaveBeenCalled();
  });

  it('says why the API refused', async () => {
    create.mockRejectedValue(new ORPCError('BAD_REQUEST', { message: 'It must end after it starts' }));
    expect(await send()).toEqual({ ok: false, error: 'It must end after it starts' });
  });
});
