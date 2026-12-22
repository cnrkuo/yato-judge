import type { ExecutionContext } from '@nestjs/common';
import type { NodeRequest } from '@nestjs/platform-node';
import { describe, expect, it } from 'vitest';
import type { AuthService } from '../modules/auth/auth.service.js';
import { fake, guest, user } from '../testing/fixtures.js';
import { AuthGuard, bearerTokenOf } from './auth.guard.js';

const request = (authorization?: string) =>
  ({
    headers: authorization === undefined ? {} : { authorization },
    socket: { remoteAddress: '198.51.100.4' },
  }) as unknown as NodeRequest & { actor?: unknown; bearerToken?: string };

describe('bearerTokenOf', () => {
  it.each([
    ['a bearer token', 'Bearer abc123 ', 'abc123'],
    ['no header', undefined, undefined],
    ['another scheme', 'Basic dXNlcjpwYXNz', undefined],
    ['an empty bearer token', 'Bearer   ', undefined],
  ])('reads %s', (_, header, token) => {
    expect(bearerTokenOf(request(header))).toBe(token);
  });
});

describe('AuthGuard', () => {
  const context = (req: NodeRequest) =>
    ({ switchToHttp: () => ({ getRequest: () => req }) }) as unknown as ExecutionContext;

  it('resolves the bearer token, from the peer address and browser, into the actor of the request', async () => {
    const calls: [string | undefined, string, string | undefined][] = [];
    const guard = new AuthGuard(
      fake<AuthService>({
        resolve: async (token: string | undefined, address: string, userAgent?: string) => {
          calls.push([token, address, userAgent]);
          return user;
        },
      }),
    );
    const req = request('Bearer abc123');
    req.headers['user-agent'] = 'Firefox/146.0';
    await guard.canActivate(context(req));
    expect({ calls, actor: req.actor }).toEqual({ calls: [['abc123', '198.51.100.4', 'Firefox/146.0']], actor: user });
  });

  it('lets guests through', async () => {
    const guard = new AuthGuard(fake<AuthService>({ resolve: async () => guest }));
    expect(await guard.canActivate(context(request()))).toBe(true);
  });
});
