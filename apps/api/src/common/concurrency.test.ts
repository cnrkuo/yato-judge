import { describe, expect, it } from 'vitest';
import { limitConcurrency } from './concurrency.js';

/** Lets every pending promise callback run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('limitConcurrency', () => {
  it('starts at most `limit` tasks at once, and the next one as one ends', async () => {
    const run = limitConcurrency(2);
    const finish: (() => void)[] = [];
    const task = () => run(() => new Promise<void>((resolve) => finish.push(resolve)));
    const tasks = [task(), task(), task()];
    await settle();
    expect(finish).toHaveLength(2);
    finish[0]?.();
    await settle();
    expect(finish).toHaveLength(3);
    for (const done of finish) done();
    await Promise.all(tasks);
  });

  it("passes on a task's result", async () => {
    await expect(limitConcurrency(1)(async () => 42)).resolves.toBe(42);
  });

  it('frees the slot of a task that fails, passing on its error', async () => {
    const run = limitConcurrency(1);
    await expect(run(async () => Promise.reject(new Error('lost')))).rejects.toThrow('lost');
    await expect(run(async () => 'next')).resolves.toBe('next');
  });
});
