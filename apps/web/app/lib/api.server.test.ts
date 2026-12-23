import { ORPCError } from '@orpc/client';
import { describe, expect, it } from 'vitest';
import { load, submit } from './api.server';

const request = new Request('http://judge.test/problems/3?tab=stats');

describe('load', () => {
  it('returns the data of a successful call', async () => {
    await expect(load(request, async () => 42)).resolves.toBe(42);
  });

  it('sends guests to the login page and back', async () => {
    const thrown = await load(request, async () => {
      throw new ORPCError('UNAUTHORIZED');
    }).catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).headers.get('Location')).toBe('/login?next=%2Fproblems%2F3%3Ftab%3Dstats');
  });

  it('turns other contract errors into the matching HTTP status', async () => {
    const thrown = await load(request, async () => {
      throw new ORPCError('FORBIDDEN', { message: 'No access' });
    }).catch((error: unknown) => error);
    expect(thrown).toMatchObject({ init: { status: 403 }, data: 'No access' });
  });

  it('explains a refusal in words the web can translate', async () => {
    const thrown = await load(request, async () => {
      throw new ORPCError('FORBIDDEN', {
        message: 'As the API says it',
        data: { key: 'contest_reference_closed', params: {} },
      });
    }).catch((error: unknown) => error);
    expect(thrown).toMatchObject({
      init: { status: 403 },
      data: 'The C++ reference is open only during a contest that allows it',
    });
  });

  it('waits for a queued write when asked to', async () => {
    let calls = 0;
    const call = async () => {
      calls++;
      if (calls < 3) throw new ORPCError('NOT_FOUND');
      return 'created';
    };
    await expect(load(request, call, { awaitCreation: true })).resolves.toBe('created');
    expect(calls).toBe(3);
  });
});

describe('submit', () => {
  it('returns contract errors for the form instead of throwing', async () => {
    const result = await submit(request, async () => {
      throw new ORPCError('CONFLICT', { message: 'This username is already taken' });
    });
    expect(result).toEqual({ ok: false, error: 'This username is already taken' });
  });

  it('translates an API error whose key and parameters it knows', async () => {
    const result = await submit(request, async () => {
      throw new ORPCError('TOO_MANY_REQUESTS', {
        message: 'Too many login attempts; try again later.',
        data: { key: 'login_too_many', params: { minutes: 3 } },
      });
    });
    expect(result).toEqual({ ok: false, error: 'Too many login attempts; try again in 3 minutes.' });
  });

  it('shows the English message for a key it does not know, or parameters that do not fit', async () => {
    const unknown = await submit(request, async () => {
      throw new ORPCError('FORBIDDEN', {
        message: 'A newer API said this',
        data: { key: 'a_newer_key', params: {} },
      });
    });
    expect(unknown).toEqual({ ok: false, error: 'A newer API said this' });
    const wrong = await submit(request, async () => {
      throw new ORPCError('TOO_MANY_REQUESTS', {
        message: 'Too many login attempts; try again in 3 minutes.',
        data: { key: 'login_too_many', params: { minutes: 'three' } },
      });
    });
    expect(wrong).toEqual({ ok: false, error: 'Too many login attempts; try again in 3 minutes.' });
  });

  it('joins validation issues into one sentence', async () => {
    const result = await submit(request, async () => {
      throw new ORPCError('BAD_REQUEST', {
        data: { issues: [{ message: 'email must be an email address' }, { message: 'password is too short' }] },
      });
    });
    expect(result).toEqual({ ok: false, error: 'email must be an email address; password is too short' });
  });

  it('still throws unexpected errors', async () => {
    await expect(
      submit(request, async () => {
        throw new TypeError('bug');
      }),
    ).rejects.toThrow(TypeError);
  });
});
