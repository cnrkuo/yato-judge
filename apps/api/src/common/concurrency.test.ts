import { describe, expect, it } from 'vitest';
import { limitConcurrency, queueByKey } from './concurrency.js';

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

describe('queueByKey', () => {
  /** A task that runs until `finish` is called, recording when it starts. */
  function blocking(started: string[], name: string) {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    return {
      task: async () => {
        started.push(name);
        await done;
        return name;
      },
      finish: () => finish(),
    };
  }

  it('runs tasks sharing a key one at a time, in the order they came', async () => {
    const queue = queueByKey();
    const started: string[] = [];
    const first = blocking(started, 'first');
    const second = blocking(started, 'second');
    const runs = [queue(['a'], first.task), queue(['a', 'b'], second.task)];
    await settle();
    expect(started).toEqual(['first']);
    first.finish();
    await settle();
    expect(started).toEqual(['first', 'second']);
    second.finish();
    await expect(Promise.all(runs)).resolves.toEqual(['first', 'second']);
  });

  it('runs tasks on other keys at once', async () => {
    const queue = queueByKey();
    const started: string[] = [];
    const first = blocking(started, 'first');
    const second = blocking(started, 'second');
    const runs = [queue(['a'], first.task), queue(['b'], second.task)];
    await settle();
    expect(started).toEqual(['first', 'second']);
    first.finish();
    second.finish();
    await Promise.all(runs);
  });

  it('never waits in a circle, whatever order the keys come in', async () => {
    const queue = queueByKey();
    const runs = [queue(['a', 'b'], async () => 'ab'), queue(['b', 'a'], async () => 'ba')];
    await expect(Promise.all(runs)).resolves.toEqual(['ab', 'ba']);
  });

  it('lets the next task go when one fails, passing on its error', async () => {
    const queue = queueByKey();
    await expect(queue(['a'], async () => Promise.reject(new Error('lost')))).rejects.toThrow('lost');
    await expect(queue(['a'], async () => 'next')).resolves.toBe('next');
  });
});
