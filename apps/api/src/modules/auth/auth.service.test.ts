import { Logger } from '@nestjs/common';
import { UserLevel } from '@yato/contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GUEST } from '../../common/actor.js';
import { hashPassword, sha256 } from '../../common/crypto.js';
import { ConflictError, ForbiddenError, TooManyRequestsError, UnauthorizedError } from '../../common/errors.js';
import { fake } from '../../testing/fixtures.js';
import { MemoryRateLimitStore } from '../../testing/rate-limits.js';
import type { UserRepository } from '../user/user.repository.js';
import { AuthService } from './auth.service.js';
import { AuthLimits } from './auth-limits.js';
import type { IpGate } from './ip-gate.js';
import type { SessionRepository, SessionUse } from './session.repository.js';

const HOME = '203.0.113.7';
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0';

const newLimits = (store = new MemoryRateLimitStore()) => new AuthLimits(store);

/** Counts that can be taken, but whose take-backs fail, as when the database went down meanwhile. */
function unforgiving() {
  const store = new MemoryRateLimitStore();
  vi.spyOn(store, 'takeBack').mockRejectedValue(new Error('still down'));
  return store;
}

const stored = (passwordHash: string, level: number = UserLevel.USER) => ({
  id: 7,
  email: 'ann@example.com',
  username: 'ann',
  level,
  locale: 'auto',
  theme: 'auto',
  passwordHash,
});

beforeEach(() => {
  // AuthLimits logs a warn line on refusals: kept out of the test output.
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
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
  passwordChangedMeanwhile = false,
) {
  const sessions: string[] = [];
  const uses: SessionUse[] = [];
  const auth = new AuthService(
    fake<UserRepository>(users),
    fake<SessionRepository>({
      create: async (hash: string, _user: unknown, _expiresAt: Date, use: SessionUse) => {
        if (passwordChangedMeanwhile) return false;
        sessions.push(hash);
        uses.push(use);
        return true;
      },
      deleteExpired: async () => undefined,
      find: async () => sessionUser && { user: sessionUser, lastActiveAt: new Date() },
      delete: async () => undefined,
    }),
    limits,
    gate,
  );
  return { auth, sessions, uses };
}

describe('AuthService.register', () => {
  const input = { email: 'ann@example.com', username: 'ann', password: 'hunter22' };
  const creating = () => ({
    registrationClash: async () => null,
    register: async (data: { passwordHash: string }) => stored(data.passwordHash),
  });

  it('opens a session and stores only the hash of its token', async () => {
    const { auth, sessions } = service(creating());
    const { token } = await auth.register(input, HOME);
    expect(sessions).toEqual([sha256(token)]);
  });

  it('records the address, browser and system the session is opened from', async () => {
    const { auth, uses } = service(creating());
    await auth.register(input, HOME, FIREFOX);
    expect(uses).toEqual([{ address: HOME, browser: 'Firefox', system: 'Windows' }]);
  });

  it('opens a new account in the automatic language', async () => {
    const { auth } = service(creating());
    const { user } = await auth.register(input, HOME);
    expect(user.locale).toBe('auto');
  });

  it('opens a new account in the automatic theme', async () => {
    const { auth } = service(creating());
    const { user } = await auth.register(input, HOME);
    expect(user.theme).toBe('auto');
  });

  it('names the identifier that is already taken', async () => {
    const { auth } = service({ registrationClash: async () => 'username' });
    await expect(auth.register(input, HOME)).rejects.toThrow(new ConflictError('This username is already registered'));
  });

  it('refuses a registration over the limit before anything is stored', async () => {
    const limits = newLimits();
    for (let i = 0; i < 100; i++) await limits.admitRegistration(HOME);
    // Without registrationClash or register: calling either would fail.
    const { auth } = service({}, limits);
    await expect(auth.register(input, HOME)).rejects.toThrow(TooManyRequestsError);
  });

  it('does not count registrations that fail', async () => {
    const limits = newLimits();
    const taken = service({ registrationClash: async () => 'email' }, limits).auth;
    for (let i = 0; i < 100; i++) await expect(taken.register(input, HOME)).rejects.toThrow(ConflictError);
    await expect(service(creating(), limits).auth.register(input, HOME)).resolves.toHaveProperty('token');
  });
});

describe('AuthService take-backs that fail', () => {
  it('report the error of a registration, not that of taking its count back', async () => {
    const { auth } = service(
      { registrationClash: async () => 'username', register: async () => undefined },
      newLimits(unforgiving()),
    );
    await expect(
      auth.register({ email: 'ann@example.com', username: 'ann', password: 'hunter22' }, HOME),
    ).rejects.toThrow(new ConflictError('This username is already registered'));
  });

  it('report the server error of a login, not that of taking its counts back', async () => {
    const { auth } = service(
      {
        findByIdentifier: async () => {
          throw new Error('connection refused');
        },
      },
      newLimits(unforgiving()),
    );
    await expect(auth.login({ identifier: 'ann', password: 'right' }, HOME)).rejects.toThrow('connection refused');
  });

  it('let a login with the right password through', async () => {
    const hash = await hashPassword('right');
    const { auth, sessions } = service({ findByIdentifier: async () => stored(hash) }, newLimits(unforgiving()));
    await auth.login({ identifier: 'ann', password: 'right' }, HOME);
    expect(sessions).toHaveLength(1);
  });
});

describe('AuthService logins that fail while counting', () => {
  it("take back no account count that was never added, leaving the account's earlier failures", async () => {
    const hash = await hashPassword('right');
    const store = new MemoryRateLimitStore();
    const limits = newLimits(store);
    // Ten failures to account 7 by its id only: the next one by id is refused.
    for (let i = 0; i < 10; i++) await limits.admitAccount(HOME, 7);
    // The login's count by name goes through; its count by id fails in the database.
    const admit = store.admit.bind(store);
    vi.spyOn(store, 'admit').mockImplementationOnce(admit).mockRejectedValueOnce(new Error('connection lost'));
    const { auth } = service({ findByIdentifier: async () => stored(hash) }, limits);
    await expect(auth.login({ identifier: 'ann', password: 'wrong' }, HOME)).rejects.toThrow('connection lost');
    await expect(limits.admitAccount(HOME, 7)).rejects.toThrow(TooManyRequestsError);
  });
});

describe('AuthService.register at the same moment as another', () => {
  it('answers a duplicate the database refuses as already registered, not as a server error', async () => {
    const { auth } = service({
      registrationClash: async () => null,
      register: async () => {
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
  it('records the address, browser and system the session is opened from', async () => {
    const hash = await hashPassword('right');
    const { auth, uses } = service({ findByIdentifier: async () => stored(hash) });
    await auth.login({ identifier: 'ann', password: 'right' }, HOME, FIREFOX);
    expect(uses).toEqual([{ address: HOME, browser: 'Firefox', system: 'Windows' }]);
  });

  it('marks a wrong password for the web to translate', async () => {
    const hash = await hashPassword('right');
    const failure = await service({ findByIdentifier: async () => stored(hash) })
      .auth.login({ identifier: 'ann', password: 'wrong' }, HOME)
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ detail: { key: 'login_wrong_credentials', params: {} } });
  });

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

  it('refuses a login whose password was changed while it was being checked', async () => {
    const hash = await hashPassword('right');
    const { auth } = service({ findByIdentifier: async () => stored(hash) }, newLimits(), openGate, undefined, true);
    await expect(auth.login({ identifier: 'ann', password: 'right' }, HOME)).rejects.toThrow(UnauthorizedError);
  });

  it('refuses banned accounts', async () => {
    const hash = await hashPassword('right');
    const banned = service({ findByIdentifier: async () => stored(hash, UserLevel.BANNED) }).auth;
    await expect(banned.login({ identifier: 'ann', password: 'right' }, HOME)).rejects.toThrow(ForbiddenError);
  });

  it('refuses a login over the limit before looking the account up', async () => {
    const limits = newLimits();
    for (let i = 0; i < 10; i++) await limits.admitLogin(HOME, 'ann');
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
    const hash = await hashPassword('right');
    let down = true;
    // The account is found, but its hash cannot be read to check the password.
    const { auth } = service({
      findByIdentifier: async () => ({
        ...stored(hash),
        get passwordHash() {
          if (down) throw new Error('connection lost');
          return hash;
        },
      }),
    });
    for (let i = 1; i <= 10; i++) {
      // Under both names, so that only the counts by the account's id could reach 10.
      const login = auth.login({ identifier: i % 2 ? 'ann' : 'ann@example.com', password: 'right' }, HOME);
      await expect(login).rejects.toThrow('connection lost');
    }
    down = false;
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

  it('resolves the user with the language they chose', async () => {
    const { auth } = service({}, newLimits(), openGate, { ...stored('x'), locale: 'zh-TW' });
    await expect(auth.resolve('token', HOME)).resolves.toMatchObject({ locale: 'zh-TW' });
  });

  it('resolves the user with the theme they chose', async () => {
    const { auth } = service({}, newLimits(), openGate, { ...stored('x'), theme: 'light' });
    await expect(auth.resolve('token', HOME)).resolves.toMatchObject({ theme: 'light' });
  });

  it('treats a session away from its assigned computer as logged out, without deleting it', async () => {
    const { auth } = service({}, newLimits(), seatGate('192.168.222.27'), stored('x'));
    await expect(auth.resolve('token', HOME)).resolves.toBe(GUEST);
    await expect(auth.resolve('token', '192.168.222.27')).resolves.toMatchObject({ id: 7, username: 'ann' });
  });
});

describe('AuthService.resolve, recording use', () => {
  const resolveAfter = async (
    minutes: number | null,
    { gate = openGate, recordUse = vi.fn<SessionRepository['recordUse']>(async () => undefined) } = {},
  ) => {
    const lastActiveAt = minutes === null ? null : new Date(Date.now() - minutes * 60_000);
    const sessions = fake<SessionRepository>({ find: async () => ({ user: stored('x'), lastActiveAt }), recordUse });
    const auth = new AuthService(fake<UserRepository>({}), sessions, newLimits(), gate);
    return { actor: await auth.resolve('token', HOME, FIREFOX), recorded: recordUse.mock.calls };
  };

  it.each<[number | null, number]>([
    [4, 0],
    [5, 1],
    [null, 1],
  ])('last recorded %s minutes ago: %i write(s)', async (minutes, writes) => {
    expect((await resolveAfter(minutes)).recorded).toHaveLength(writes);
  });

  it('records the address, browser and system', async () => {
    expect((await resolveAfter(null)).recorded[0]).toEqual([
      sha256('token'),
      { address: HOME, browser: 'Firefox', system: 'Windows' },
      expect.any(Date),
    ]);
  });

  it('replaces only a record 5 minutes old, so requests arriving together write once', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-22T10:00:00Z'), toFake: ['Date'] });
    const [, , olderThan] = (await resolveAfter(null)).recorded[0] ?? [];
    expect(olderThan).toEqual(new Date('2026-12-22T09:55:00Z'));
  });

  it('records nothing for a session the IP restriction refuses', async () => {
    const { recorded } = await resolveAfter(null, { gate: seatGate('192.168.222.27') });
    expect(recorded).toEqual([]);
  });

  it('keeps the user signed in when recording fails', async () => {
    const recordUse = vi.fn<SessionRepository['recordUse']>(async () => Promise.reject(new Error('database down')));
    expect((await resolveAfter(null, { recordUse })).actor).toMatchObject({ id: 7 });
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
