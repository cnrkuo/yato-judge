import { UserLevel } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loader as newBoard } from './board-new';
import { loader as newContest } from './contest-new';

const api = vi.hoisted(() => ({ auth: { me: vi.fn() } }));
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
