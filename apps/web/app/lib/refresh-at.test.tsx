// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRefreshAt } from './revalidate';

const revalidate = vi.hoisted(() => vi.fn());
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useRevalidator: () => ({ revalidate, state: 'idle' }),
}));

const now = new Date('2026-12-01T09:00:00Z');
const inSeconds = (seconds: number) => new Date(now.getTime() + seconds * 1000).toISOString();
/** Lets `ms` pass, running the timers and effects due meanwhile. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ now });
  revalidate.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useRefreshAt', () => {
  it('reloads the page data one second after the moment', async () => {
    renderHook(() => useRefreshAt(inSeconds(60)));
    await pass(60_999);
    const early = revalidate.mock.calls.length;
    await pass(1);
    expect([early, revalidate.mock.calls.length]).toEqual([0, 1]);
  });

  it('asks again every five seconds afterwards, for two minutes, in case the server disagreed', async () => {
    renderHook(() => useRefreshAt(inSeconds(0)));
    await pass(1000);
    for (let step = 0; step < 30; step++) await pass(5000);
    // At 1 s, then every 5 s while the moment is under 2 minutes past: 1 s, 6 s, …, 121 s.
    expect(revalidate.mock.calls.length).toBe(25);
  });

  it.each([
    ['without a moment', null],
    ['for a moment too far ahead for a timer', inSeconds(30 * 24 * 3600)],
    ['for a moment long past', inSeconds(-180)],
  ])('does nothing %s', async (_, instant) => {
    renderHook(() => useRefreshAt(instant));
    await pass(10 * 60_000);
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('stops waiting once the page goes away', async () => {
    const { unmount } = renderHook(() => useRefreshAt(inSeconds(60)));
    unmount();
    await pass(120_000);
    expect(revalidate).not.toHaveBeenCalled();
  });
});
