import { ContestProblemState, TeamState } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action, loader } from './contest-edit';

const api = vi.hoisted(() => ({
  contest: { settings: vi.fn(), participants: vi.fn(), setParticipant: vi.fn(), update: vi.fn() },
}));
vi.mock('~/lib/orpc', () => ({ api }));

const post = (fields: Record<string, string>) =>
  action({
    request: new Request('http://judge.test/contests/9/edit', { method: 'POST', body: new URLSearchParams(fields) }),
    params: { id: '9' },
  } as unknown as Parameters<typeof action>[0]);

beforeEach(() => {
  for (const procedure of Object.values(api.contest)) procedure.mockReset().mockResolvedValue({ ok: true });
});

describe('contest editor loader', () => {
  it('writes the problems one per line, naming only states other than normal', async () => {
    api.contest.settings.mockResolvedValue({
      title: 'Weekly',
      problems: [
        { tag: 'A', problemId: 12, state: ContestProblemState.NORMAL },
        { tag: 'B', problemId: 15, state: ContestProblemState.HIDDEN },
        { tag: 'C', problemId: 9, state: ContestProblemState.READONLY },
      ],
    });
    api.contest.participants.mockResolvedValue([]);
    const { settings } = await loader({
      request: new Request('http://judge.test/contests/9/edit'),
      params: { id: '9' },
    } as unknown as Parameters<typeof loader>[0]);
    expect(settings.problems).toBe('A 12\nB 15 hidden\nC 9 readonly');
  });
});

describe('contest editor action', () => {
  it("changes a participant's state", async () => {
    const result = await post({ intent: 'participant', username: 'ann', state: String(TeamState.REJECTED) });
    expect([api.contest.setParticipant.mock.calls[0]?.[0], result]).toEqual([
      { id: 9, username: 'ann', state: TeamState.REJECTED },
      { intent: 'participant', ok: true, data: { ok: true }, message: 'Participants updated.' },
    ]);
  });

  it('takes a state it does not offer as pending', async () => {
    await post({ intent: 'participant', username: 'ann', state: String(TeamState.NOT_REGISTERED) });
    expect(api.contest.setParticipant.mock.calls[0]?.[0]).toMatchObject({ state: TeamState.PENDING });
  });

  it('shows a settings form it cannot read in the settings card, without saving', async () => {
    const result = await post({ title: 'Weekly', startAt: 'soon' });
    expect([result, api.contest.update.mock.calls.length]).toEqual([
      expect.objectContaining({ intent: 'settings', ok: false }),
      0,
    ]);
  });
});

describe('contest editor action, saving the settings', () => {
  const settings = { title: 'Weekly', startAt: '2026-12-01T09:00', endAt: '2026-12-01T12:00', languages: 'cpp' };

  it('updates this contest and confirms in the settings card', async () => {
    const result = await post(settings);
    expect([api.contest.update.mock.calls[0]?.[0], result]).toEqual([
      expect.objectContaining({ id: 9, title: 'Weekly' }),
      { intent: 'settings', ok: true, data: { ok: true }, message: 'Contest saved.' },
    ]);
  });
});
