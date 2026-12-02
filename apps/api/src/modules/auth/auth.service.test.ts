import { Logger } from '@nestjs/common';
import { UserLevel } from '@yato/contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GUEST } from '../../common/actor.js';
import { hashPassword, sha256 } from '../../common/crypto.js';
import { ConflictError, ForbiddenError, TooManyRequestsError, UnauthorizedError } from '../../common/errors.js';
import { RateLimiter } from '../../common/rate-limiter.js';
import { fake } from '../../testing/fixtures.js';
import type { UserRepository } from '../user/user.repository.js';
import { AuthService } from './auth.service.js';
import { AuthLimits } from './auth-limits.js';
import type { IpGate } from './ip-gate.js';
import type { SessionRepository } from './session.repository.js';

const HOME = '203.0.113.7';

/** Limits as the API keeps them, from scratch. */
const newLimits = () => new AuthLimits(new RateLimiter(), new RateLimiter());

/** PHP `password_hash('secret', PASSWORD_BCRYPT)`. */
const LEGACY_SECRET = '$2y$10$92n.WHfZxBLEGhGmEcsOGOK4cUsxFRu4gGfFKrxhYd6o8NuoGySHu';

const stored = (passwordHash: string, level: number = UserLevel.USER) => ({
  id: 7,
  email: 'ann@example.com',
  username: 'ann',
  level,
  passwordHash,
});

beforeEach(() => {
  // AuthLimits logs a warn line on refusals: kept out of the test output.
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** An IP gate that lets everyone through, or one that keeps accounts on `seat`. */
const openGate = fake<IpGate>({ check: async () => true });
const seatGate = (seat: string) => fake<IpGate>({ check: async (_user: unknown, address: string) => address === seat });

function service(
  users: Partial<Record<keyof UserRepository, unknown>>,
  limits = newLimits(),
  gate = openGate,
  sessionUser?: ReturnType<typeof stored>,
) {
  const sessions: string[] = [];
  const updates: unknown[][] = [];
  const auth = new AuthService(
    fake<UserRepository>({ update: async (...args: unknown[]) => void updates.push(args), ...users }),
    fake<SessionRepository>({
      create: async (hash: string) => void sessions.push(hash),
      deleteExpired: async () => undefined,
      findUser: async () => sessionUser,
      delete: async () => undefined,
    }),
    limits,
    gate,
  );
  return { auth, sessions, updates };
}

describe('AuthService.register', () => {
  const input = { email: 'ann@example.com', username: 'ann', password: 'hunter22' };
  const creating = (count: number) => ({
    registrationClash: async () => null,
    count: async () => count,
    create: async (data: { level: number; passwordHash: string }) => ({
      ...stored(data.passwordHash),
      level: data.level,
    }),
  });

  it('makes the very first account the site owner, later ones users', async () => {
    expect((await service(creating(0)).auth.register(input, HOME)).user.level).toBe(UserLevel.ROOT);
    expect((await service(creating(5)).auth.register(input, HOME)).user.level).toBe(UserLevel.USER);
  });

  it('opens a session and stores only the hash of its token', async () => {
    const { auth, sessions } = service(creating(1));
    const { token } = await auth.register(input, HOME);
    expect(sessions).toEqual([sha256(token)]);
  });

  it('names the identifier that is already taken', async () => {
    const { auth } = service({ registrationClash: async () => 'username' });
    await expect(auth.register(input, HOME)).rejects.toThrow(new ConflictError('This username is already registered'));
  });

  it('refuses a registration over the limit before anything is stored', async () => {
    const limits = newLimits();
    for (let i = 0; i < 100; i++) limits.admitRegistration(HOME);
    // Without registrationClash or create: calling either would fail.
    const { auth } = service({}, limits);
    await expect(auth.register(input, HOME)).rejects.toThrow(TooManyRequestsError);
  });

  it('does not count registrations that fail', async () => {
    const limits = newLimits();
    const taken = service({ registrationClash: async () => 'email' }, limits).auth;
    for (let i = 0; i < 100; i++) await expect(taken.register(input, HOME)).rejects.toThrow(ConflictError);
    await expect(service(creating(1), limits).auth.register(input, HOME)).resolves.toHaveProperty('token');
  });
});

describe('AuthService.register at the same moment as another', () => {
  it('answers a duplicate the database refuses as already registered, not as a server error', async () => {
    const { auth } = service({
      registrationClash: async () => null,
      count: async () => 1,
      create: async () => {
        throw Object.assign(new Error('Failed query'), {
          cause: Object.assign(new Error('duplicate key'), { code: '23505' }),
        });
      },
    });
    await expect(
      auth.register({ email: 'Ann@example.com', username: 'ann', password: 'hunter22' }, HOME),
    ).rejects.toThrow(new ConflictError('This e-mail or username is already registered'));
  });
});

describe('AuthService.login', () => {
  it('rejects unknown accounts and wrong passwords alike', async () => {
    const hash = await hashPassword('right');
    await expect(
      service({ findByIdentifier: async () => undefined }).auth.login({ identifier: 'x', password: 'y' }, HOME),
    ).rejects.toThrow(UnauthorizedError);
    await expect(
      service({ findByIdentifier: async () => stored(hash) }).auth.login(
        { identifier: 'ann', password: 'wrong' },
        HOME,
      ),
    ).rejects.toThrow(UnauthorizedError);
  });

  it('refuses banned accounts', async () => {
    const hash = await hashPassword('right');
    const banned = service({ findByIdentifier: async () => stored(hash, UserLevel.BANNED) }).auth;
    await expect(banned.login({ identifier: 'ann', password: 'right' }, HOME)).rejects.toThrow(ForbiddenError);
  });

  it('accepts a password hash from the PHP system and upgrades it', async () => {
    const { auth, updates } = service({ findByIdentifier: async () => stored(LEGACY_SECRET) });
    await expect(auth.login({ identifier: 'ann', password: 'secret' }, HOME)).resolves.toHaveProperty('token');
    expect(updates).toHaveLength(1);
    expect(String((updates[0]?.[1] as { passwordHash: string }).passwordHash)).toMatch(/^scrypt\$/);
  });

  it('refuses a login over the limit before looking the account up', async () => {
    const limits = newLimits();
    for (let i = 0; i < 10; i++) limits.admitLogin(HOME, 'ann');
    // Without findByIdentifier: looking the account up would fail.
    const { auth } = service({}, limits);
    await expect(auth.login({ identifier: 'ann', password: 'right' }, HOME)).rejects.toThrow(TooManyRequestsError);
  });

  it('counts wrong passwords until even the right one is refused', async () => {
    const hash = await hashPassword('right');
    const { auth } = service({ findByIdentifier: async () => stored(hash) });
    for (let i = 0; i < 10; i++) {
      await expect(auth.login({ identifier: 'ann', password: 'wrong' }, HOME)).rejects.toThrow(UnauthorizedError);
    }
    await expect(auth.login({ identifier: 'ann', password: 'right' }, HOME)).rejects.toThrow(TooManyRequestsError);
  });

  it('counts an unknown account like a wrong password', async () => {
    const { auth } = service({ findByIdentifier: async () => undefined });
    for (let i = 0; i < 10; i++) {
      await expect(auth.login({ identifier: 'ann', password: 'y' }, HOME)).rejects.toThrow(UnauthorizedError);
    }
    await expect(auth.login({ identifier: 'ann', password: 'y' }, HOME)).rejects.toThrow(TooManyRequestsError);
  });

  it('does not count logins that fail for a server error', async () => {
    const hash = await hashPassword('right');
    let down = true;
    const { auth } = service({
      findByIdentifier: async () => {
        if (down) throw new Error('connection refused');
        return stored(hash);
      },
    });
    for (let i = 0; i < 10; i++) {
      await expect(auth.login({ identifier: 'ann', password: 'right' }, HOME)).rejects.toThrow('connection refused');
    }
    down = false;
    await expect(auth.login({ identifier: 'ann', password: 'right' }, HOME)).resolves.toHaveProperty('token');
  });

  it('does not count logins that fail for a server error once the account is found', async () => {
    // bcrypt allows 4 to 31 rounds, so checking a password against this fails.
    let passwordHash = '$2y$99$92n.WHfZxBLEGhGmEcsOGOK4cUsxFRu4gGfFKrxhYd6o8NuoGySHu';
    const { auth } = service({ findByIdentifier: async () => stored(passwordHash) });
    for (let i = 1; i <= 10; i++) {
      // Under both names, so that only the counts by the account's id could reach 10.
      const login = auth.login({ identifier: i % 2 ? 'ann' : 'ann@example.com', password: 'right' }, HOME);
      await expect(login).rejects.toThrow('Illegal number of rounds');
    }
    passwordHash = await hashPassword('right');
    await expect(auth.login({ identifier: 'ann', password: 'right' }, HOME)).resolves.toHaveProperty('token');
  });

  describe('names an account by e-mail or username, and counts it once', () => {
    // A hash no password matches, checked without hashing anything.
    const ann = stored('no password matches this');
    const byEitherName = {
      findByIdentifier: async (identifier: string) => (/^ann(@example\.com)?$/.test(identifier) ? ann : undefined),
    };
    const nameOf = (i: number) => (i % 2 ? 'ann' : 'ann@example.com');

    it('refuses an account after 100 failures, whichever name they used', async () => {
      const { auth } = service(byEitherName);
      for (let i = 1; i <= 100; i++) {
        const login = auth.login({ identifier: nameOf(i), password: 'wrong' }, `192.0.2.${i}`);
        await expect(login).rejects.toThrow(UnauthorizedError);
      }
      await expect(auth.login({ identifier: 'ann', password: 'wrong' }, HOME)).rejects.toThrow(
        new TooManyRequestsError('Too many login attempts; try again in 60 minutes.'),
      );
    });

    it('counts a login the account refuses under the name it gave', async () => {
      const limits = newLimits();
      const { auth } = service(byEitherName, limits);
      for (let i = 1; i <= 10; i++) {
        await expect(auth.login({ identifier: nameOf(i), password: 'wrong' }, HOME)).rejects.toThrow(UnauthorizedError);
      }
      // 5 failures under each name: the account refuses the next 5...
      for (let i = 0; i < 5; i++) {
        await expect(auth.login({ identifier: 'ann', password: 'wrong' }, HOME)).rejects.toThrow(TooManyRequestsError);
      }
      // ...which make 10 under 'ann', refused before the account is looked up.
      const { auth: withoutLookup } = service({}, limits);
      await expect(withoutLookup.login({ identifier: 'ann', password: 'wrong' }, HOME)).rejects.toThrow(
        TooManyRequestsError,
      );
    });

    it('refuses the 11th failed login to an account from one address, whichever name they used', async () => {
      const { auth } = service(byEitherName);
      for (let i = 1; i <= 10; i++) {
        await expect(auth.login({ identifier: nameOf(i), password: 'wrong' }, HOME)).rejects.toThrow(UnauthorizedError);
      }
      await expect(auth.login({ identifier: 'ann', password: 'wrong' }, HOME)).rejects.toThrow(
        new TooManyRequestsError('Too many login attempts; try again in 15 minutes.'),
      );
    });
  });

  it("clears an address's failures for an account once a login succeeds", async () => {
    const hash = await hashPassword('right');
    const { auth } = service({ findByIdentifier: async () => stored(hash) });
    const wrong = async () => {
      for (let i = 0; i < 9; i++) {
        await expect(auth.login({ identifier: 'ann', password: 'wrong' }, HOME)).rejects.toThrow(UnauthorizedError);
      }
    };
    await wrong();
    await expect(auth.login({ identifier: 'ann', password: 'right' }, HOME)).resolves.toHaveProperty('token');
    await wrong();
    await expect(auth.login({ identifier: 'ann', password: 'right' }, HOME)).resolves.toHaveProperty('token');
  });
});

describe('AuthService.resolve', () => {
  it('treats a missing or unknown token as the guest', async () => {
    const { auth } = service({});
    await expect(auth.resolve(undefined, HOME)).resolves.toBe(GUEST);
    await expect(auth.resolve('nope', HOME)).resolves.toBe(GUEST);
  });

  it('treats a session away from its assigned computer as logged out, without deleting it', async () => {
    const { auth } = service({}, newLimits(), seatGate('192.168.222.27'), stored('x'));
    await expect(auth.resolve('token', HOME)).resolves.toBe(GUEST);
    await expect(auth.resolve('token', '192.168.222.27')).resolves.toMatchObject({ id: 7, username: 'ann' });
  });
});

describe('AuthService.login with the IP restriction on', () => {
  it('refuses the right password away from the assigned computer', async () => {
    const hash = await hashPassword('right');
    const { auth, sessions } = service(
      { findByIdentifier: async () => stored(hash) },
      newLimits(),
      seatGate('192.168.222.27'),
    );
    await expect(auth.login({ identifier: 'ann', password: 'right' }, HOME)).rejects.toThrow(
      new ForbiddenError('This account can only be used from its assigned computer.'),
    );
    expect(sessions).toEqual([]);
    await expect(auth.login({ identifier: 'ann', password: 'right' }, '192.168.222.27')).resolves.toHaveProperty(
      'token',
    );
  });
});
