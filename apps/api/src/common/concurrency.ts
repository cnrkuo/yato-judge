/**
 * Runs at most `limit` tasks at once; the others wait, in order, for one to
 * end. A task's slot is freed whether it succeeds or fails.
 */
export function limitConcurrency(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (task) => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      return await task();
    } finally {
      // The slot passes straight to the next waiting task, if any.
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

/**
 * Runs tasks one at a time per key: a task waits for every earlier task that
 * shares one of its keys, and runs at once beside tasks on other keys. Keys
 * are taken in sorted order, so two tasks never wait on each other in a
 * circle. Within one process only: across processes, the database's locks
 * still decide.
 */
export function queueByKey(): <T>(keys: readonly string[], task: () => Promise<T>) => Promise<T> {
  // The end of each key's queue: settles when the last task in it is done.
  const tails = new Map<string, Promise<void>>();
  return async (keys, task) => {
    const releases: (() => void)[] = [];
    try {
      for (const key of [...new Set(keys)].sort()) {
        const before = tails.get(key);
        let release!: () => void;
        const tail = new Promise<void>((resolve) => {
          release = resolve;
        });
        tails.set(key, tail);
        releases.push(() => {
          release();
          // Last in the queue: nothing waits on it, so the key needs no entry.
          if (tails.get(key) === tail) tails.delete(key);
        });
        await before;
      }
      return await task();
    } finally {
      for (const release of releases) release();
    }
  };
}
