import { ORPCError } from '@orpc/client';
import { TeamState } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action, loader } from './contest';

const api = vi.hoisted(() => ({ contest: { get: vi.fn(), register: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const register = (fields: Record<string, string> = {}) =>
  action({
    request: new Request('http://judge.test/contests/9', { method: 'POST', body: new URLSearchParams(fields) }),
    params: { id: '9' },
  } as unknown as Parameters<typeof action>[0]);

beforeEach(() => {
  api.contest.get.mockReset();
  api.contest.register.mockReset();
});

describe('contest loader', () => {
  it('sends the description as HTML', async () => {
    api.contest.get.mockResolvedValue({ id: 9, title: 'Weekly', description: '*Good luck*' });
    const contest = await loader({
      request: new Request('http://judge.test/contests/9'),
      params: { id: '9' },
    } as unknown as Parameters<typeof loader>[0]);
    expect(contest.description).toContain('<em>Good luck</em>');
  });
});

describe('contest action', () => {
  it.each([
    [TeamState.ACCEPTED, 'You are registered.'],
    [TeamState.PENDING, 'Registered — waiting for approval.'],
  ])('confirms a registration that ends up in state %i', async (state, message) => {
    api.contest.register.mockResolvedValue({ state });
    expect(await register()).toEqual({ ok: true, message });
  });

  it('passes the contest password on when one is typed', async () => {
    api.contest.register.mockResolvedValue({ state: TeamState.ACCEPTED });
    await register({ password: 'swordfish' });
    await register();
    expect(api.contest.register.mock.calls.map(([input]) => input)).toEqual([
      { id: 9, password: 'swordfish' },
      { id: 9, password: undefined },
    ]);
  });

  it('shows why the registration was refused', async () => {
    api.contest.register.mockRejectedValue(new ORPCError('FORBIDDEN', { message: 'Wrong contest password' }));
    expect(await register({ password: 'guess' })).toEqual({ ok: false, error: 'Wrong contest password' });
  });
});
