import { ORPCError } from '@orpc/nest';
import { describe, expect, it } from 'vitest';
import { ForbiddenError } from './errors.js';
import { orpcConfig, withTypedErrors } from './orpc.js';

describe('withTypedErrors', () => {
  it('passes events through and turns a late domain error into its contract error', async () => {
    async function* events() {
      yield 1;
      throw new ForbiddenError('No longer yours to see');
    }
    const stream = withTypedErrors(events());
    expect((await stream.next()).value).toBe(1);
    const failure = await stream.next().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ORPCError);
    expect(failure).toMatchObject({ code: 'FORBIDDEN', message: 'No longer yours to see' });
  });

  it('leaves other errors alone and closes the source when the reader stops', async () => {
    let closed = false;
    async function* events() {
      try {
        yield 1;
        throw new Error('boom');
      } finally {
        closed = true;
      }
    }
    await expect(withTypedErrors(events()).next()).resolves.toMatchObject({ value: 1 });
    const stream = withTypedErrors(events());
    await stream.next();
    closed = false;
    await stream.return();
    expect(closed).toBe(true);
    const failing = withTypedErrors(events());
    await failing.next();
    await expect(failing.next()).rejects.toThrow('boom');
  });
});

describe('orpcConfig interceptor', () => {
  const intercept = orpcConfig.interceptors![0]!;
  const run = (next: () => Promise<unknown>) =>
    (intercept as (options: { next: () => Promise<unknown> }) => Promise<unknown>)({ next });

  it('returns what the procedure returns', async () => {
    await expect(run(async () => 'answer')).resolves.toBe('answer');
  });

  it("carries the error's translation key and parameters in the data", async () => {
    const failure = await run(async () => {
      throw new ForbiddenError('Wrong contest password', { key: 'contest_wrong_password', params: {} });
    }).catch((error: unknown) => error);
    expect(failure).toMatchObject({
      code: 'FORBIDDEN',
      message: 'Wrong contest password',
      data: { key: 'contest_wrong_password', params: {} },
    });
  });

  it('turns a domain error into its contract error', async () => {
    const failure = await run(async () => {
      throw new ForbiddenError('Not yours');
    }).catch((error: unknown) => error);
    expect(failure).toMatchObject({ constructor: ORPCError, code: 'FORBIDDEN', message: 'Not yours' });
  });

  it('passes contract errors through unchanged', async () => {
    const thrown = new ORPCError('NOT_FOUND');
    await expect(
      run(async () => {
        throw thrown;
      }),
    ).rejects.toBe(thrown);
  });

  it('rethrows an unexpected error, for a 500', async () => {
    const thrown = new TypeError('bug');
    await expect(
      run(async () => {
        throw thrown;
      }),
    ).rejects.toBe(thrown);
  });
});
