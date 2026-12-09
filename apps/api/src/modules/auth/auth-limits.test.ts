import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { TooManyRequestsError } from '../../common/errors.js';
import { MemoryRateLimitStore } from '../../testing/rate-limits.js';
import { AuthLimits } from './auth-limits.js';

const MINUTE = 60_000;
const HOME = '203.0.113.7';
const AWAY = '198.51.100.9';

const loginRefused = (wait: string) => new TooManyRequestsError(`Too many login attempts; try again in ${wait}.`);
const registrationRefused = (wait: string) =>
  new TooManyRequestsError(`Too many accounts were registered from your network; try again in ${wait}.`);

let t: number;
let store: MemoryRateLimitStore;
let limits: AuthLimits;
let warn: MockInstance<Logger['warn']>;

beforeEach(() => {
  t = 0;
  // Counts on a clock the test sets.
  store = new MemoryRateLimitStore(() => t);
  limits = new AuthLimits(store);
  // Refusals log warn lines: kept out of the test output, and checked where it matters.
  warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** `count` login attempts that fail: a failure needs no call after `admitLogin`. */
async function failLogins(count: number, address: string, identifier: string) {
  for (let i = 0; i < count; i++) await limits.admitLogin(address, identifier);
}

/** `count` failed logins to account 7, found under `identifier`: they pass both checks. */
async function failAccountLogins(count: number, address: string, identifier = 'ann') {
  for (let i = 0; i < count; i++) {
    await limits.admitLogin(address, identifier);
    await limits.admitAccount(address, 7);
  }
}

describe('AuthLimits logins', () => {
  it('refuses the 11th failed login to an account from one address', async () => {
    await failLogins(10, HOME, 'ann');
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(loginRefused('15 minutes'));
  });

  it('still admits other addresses to that account', async () => {
    await failLogins(10, HOME, 'ann');
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(TooManyRequestsError);
    await expect(limits.admitLogin(AWAY, 'ann')).resolves.toHaveProperty('windows');
  });

  it('treats the account name without regard to case or surrounding spaces', async () => {
    await failLogins(10, HOME, ' Ann');
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(loginRefused('15 minutes'));
  });

  it("clears an address's failures on a successful login", async () => {
    await failLogins(9, HOME, 'ann');
    const login = await limits.admitLogin(HOME, 'ann');
    const account = await limits.admitAccount(HOME, 7);
    await limits.loginSucceeded(HOME, 'ann', login, { id: 7, admitted: account });
    await failLogins(9, HOME, 'ann');
    await expect(limits.admitLogin(HOME, 'ann')).resolves.toHaveProperty('windows');
  });

  it('refuses an account after 100 failures from any addresses', async () => {
    for (let i = 1; i <= 100; i++) await failLogins(1, `192.0.2.${i}`, 'ann');
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(loginRefused('60 minutes'));
  });

  it('admits a classroom behind one address', async () => {
    for (let i = 0; i < 100; i++) {
      await failLogins(2, HOME, `student${i}`);
      const login = await limits.admitLogin(HOME, `student${i}`);
      const account = await limits.admitAccount(HOME, i);
      await limits.loginSucceeded(HOME, `student${i}`, login, { id: i, admitted: account });
    }
  });

  it('caps one address at 300 logins in 10 minutes', async () => {
    for (let i = 0; i < 300; i++) {
      const login = await limits.admitLogin(HOME, `student${i}`);
      const account = await limits.admitAccount(HOME, i);
      await limits.loginSucceeded(HOME, `student${i}`, login, { id: i, admitted: account });
    }
    await expect(limits.admitLogin(HOME, 'student300')).rejects.toThrow(loginRefused('10 minutes'));
    t = 10 * MINUTE;
    await expect(limits.admitLogin(HOME, 'student301')).resolves.toHaveProperty('windows');
  });

  it('counts an IPv6 /64 as one address', async () => {
    for (let i = 1; i <= 10; i++) await failLogins(1, `2001:db8::${i.toString(16)}`, 'ann');
    await expect(limits.admitLogin('2001:db8::ffff', 'ann')).rejects.toThrow(loginRefused('15 minutes'));
  });

  it('does not count refused attempts against the account', async () => {
    await failLogins(10, HOME, 'ann');
    for (let i = 10; i < 100; i++) await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(TooManyRequestsError);
    // Only the 10 admitted attempts count as failures for ann.
    await expect(limits.admitLogin(AWAY, 'ann')).resolves.toHaveProperty('windows');
  });

  it('names the longest wait when several limits are reached', async () => {
    await failLogins(10, HOME, 'ann');
    t = 5 * MINUTE;
    for (let i = 1; i <= 90; i++) await failLogins(1, `192.0.2.${i}`, 'ann');
    // (HOME, ann) is free again in 10 minutes, but ann's window started at 0.
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(loginRefused('55 minutes'));
  });

  it('rounds the wait up to whole minutes', async () => {
    await failLogins(10, HOME, 'ann');
    t = 14 * MINUTE + 1;
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(loginRefused('1 minute'));
  });

  it('logs the first refusal in one warn line naming the limit, the address and the account', async () => {
    await failLogins(10, HOME, ' Ann');
    expect(warn).not.toHaveBeenCalled();
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(TooManyRequestsError);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Refused a login to account "ann" from 203.0.113.7 (limit reached: failed logins per address and account)',
    );
  });

  it('logs only the first refusal by a limit in each of its windows', async () => {
    await failLogins(10, HOME, 'ann');
    for (let i = 0; i < 2; i++) await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(TooManyRequestsError);
    expect(warn).toHaveBeenCalledOnce();
    t = 15 * MINUTE;
    await failLogins(10, HOME, 'ann');
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(TooManyRequestsError);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('AuthLimits logins to an existing account', () => {
  it('refuses an account after 100 failures from any addresses, by its id', async () => {
    for (let i = 1; i <= 100; i++) await failAccountLogins(1, `192.0.2.${i}`, i % 2 ? 'ann' : 'ann@example.com');
    await limits.admitLogin(HOME, 'ann');
    await expect(limits.admitAccount(HOME, 7)).rejects.toThrow(loginRefused('60 minutes'));
  });

  it('does not count refused attempts against the account', async () => {
    await failAccountLogins(10, HOME);
    for (let i = 10; i < 100; i++) await expect(limits.admitAccount(HOME, 7)).rejects.toThrow(TooManyRequestsError);
    // Only the 10 admitted attempts count as failures for the account.
    await expect(limits.admitAccount(AWAY, 7)).resolves.toHaveProperty('windows');
  });

  it("takes back only the account's failure a successful login counted", async () => {
    for (let i = 1; i <= 99; i++) await limits.admitAccount(`192.0.2.${i}`, 7);
    const login = await limits.admitLogin(HOME, 'ann');
    const account = await limits.admitAccount(HOME, 7);
    await limits.loginSucceeded(HOME, 'ann', login, { id: 7, admitted: account });
    // The 99 failures from elsewhere still count: one more is admitted, then none.
    await expect(limits.admitAccount(AWAY, 7)).resolves.toHaveProperty('windows');
    await expect(limits.admitAccount('192.0.2.200', 7)).rejects.toThrow(loginRefused('60 minutes'));
  });

  it('takes back the failures counted for a login aborted by a server error, and only those', async () => {
    await failAccountLogins(9, HOME);
    for (let i = 0; i < 10; i++) {
      const login = await limits.admitLogin(HOME, 'ann');
      const account = await limits.admitAccount(HOME, 7);
      await limits.loginAborted(HOME, 'ann', login, { id: 7, admitted: account });
    }
    // Only the 9 failures count: the 10th is admitted, the 11th refused.
    await expect(failAccountLogins(1, HOME)).resolves.toBeUndefined();
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(loginRefused('15 minutes'));
    await expect(limits.admitAccount(HOME, 7)).rejects.toThrow(loginRefused('15 minutes'));
  });

  it('still counts a login aborted by a server error toward its address', async () => {
    for (let i = 0; i < 300; i++) {
      const admitted = await limits.admitLogin(HOME, `student${i}`);
      await limits.loginAborted(HOME, `student${i}`, admitted);
    }
    await expect(limits.admitLogin(HOME, 'student300')).rejects.toThrow(loginRefused('10 minutes'));
  });

  it('logs a refusal in one warn line naming the limit, the address and the account', async () => {
    await failAccountLogins(10, HOME);
    await expect(limits.admitAccount(HOME, 7)).rejects.toThrow(TooManyRequestsError);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Refused a login to account #7 from 203.0.113.7 (limit reached: failed logins per address and account)',
    );
  });
});

describe('AuthLimits registrations', () => {
  it('refuses the 101st registration from one address in an hour, then admits again', async () => {
    for (let i = 0; i < 100; i++) await limits.admitRegistration(HOME);
    await expect(limits.admitRegistration(HOME)).rejects.toThrow(registrationRefused('60 minutes'));
    t = 60 * MINUTE;
    await expect(limits.admitRegistration(HOME)).resolves.toHaveProperty('windows');
  });

  it('takes back only the registration that failed', async () => {
    for (let i = 0; i < 99; i++) await limits.admitRegistration(HOME);
    const admitted = await limits.admitRegistration(HOME);
    await limits.registrationFailed(HOME, admitted);
    // The 99 earlier registrations still count: one more is admitted, then none.
    await expect(limits.admitRegistration(HOME)).resolves.toHaveProperty('windows');
    await expect(limits.admitRegistration(HOME)).rejects.toThrow(registrationRefused('60 minutes'));
  });

  it('does not count a failed registration', async () => {
    for (let i = 0; i < 150; i++) {
      const admitted = await limits.admitRegistration(HOME);
      await limits.registrationFailed(HOME, admitted);
    }
    await expect(limits.admitRegistration(HOME)).resolves.toHaveProperty('windows');
  });
});

describe('AuthLimits password changes', () => {
  /** `count` tries at account 7's current password that fail. */
  const guess = async (count: number, address: string) => {
    for (let i = 0; i < count; i++) await limits.admitPasswordChange(address, 7);
  };

  it('refuses the 11th wrong password from one address, leaving the account open from others', async () => {
    await guess(10, HOME);
    await expect(limits.admitPasswordChange(HOME, 7)).rejects.toThrow(TooManyRequestsError);
    await expect(limits.admitPasswordChange(AWAY, 7)).resolves.toHaveProperty('windows');
  });

  it('refuses the account after 100 wrong passwords spread over addresses', async () => {
    for (let host = 1; host <= 10; host++) await guess(10, `192.0.2.${host}`);
    await expect(limits.admitPasswordChange(HOME, 7)).rejects.toThrow(TooManyRequestsError);
  });

  it('starts over after the right password', async () => {
    await guess(9, HOME);
    const admitted = await limits.admitPasswordChange(HOME, 7);
    await limits.passwordChangeSucceeded(HOME, 7, admitted);
    await expect(guess(10, HOME)).resolves.toBeUndefined();
  });

  it('does not count against logging in', async () => {
    await guess(10, HOME);
    await expect(limits.admitAccount(HOME, 7)).resolves.toHaveProperty('windows');
  });
});

describe('AuthLimits contest passwords', () => {
  /** `count` wrong guesses by `accountId` at the password of `contestId`. */
  const guess = async (count: number, accountId: number, contestId = 1, address = HOME) => {
    for (let i = 0; i < count; i++) await limits.admitContestPassword(address, accountId, contestId);
  };

  it('refuses an account the 11th wrong password of a contest, from any address, but not of another contest', async () => {
    await guess(10, 7);
    await expect(limits.admitContestPassword(AWAY, 7, 1)).rejects.toThrow(TooManyRequestsError);
    await expect(limits.admitContestPassword(HOME, 7, 2)).resolves.toHaveProperty('windows');
  });

  it('refuses an address after 100 wrong passwords of a contest spread over accounts', async () => {
    for (let accountId = 1; accountId <= 10; accountId++) await guess(10, accountId);
    await expect(limits.admitContestPassword(HOME, 11, 1)).rejects.toThrow(TooManyRequestsError);
    await expect(limits.admitContestPassword(AWAY, 11, 1)).resolves.toHaveProperty('windows');
  });

  it('does not count right passwords against a classroom sharing one address', async () => {
    for (let accountId = 1; accountId <= 200; accountId++) {
      const admitted = await limits.admitContestPassword(HOME, accountId, 1);
      await limits.contestPasswordSucceeded(HOME, accountId, 1, admitted);
    }
    await expect(limits.admitContestPassword(HOME, 201, 1)).resolves.toHaveProperty('windows');
  });
});

describe('AuthLimits clearing', () => {
  const ann = { id: 7, username: 'ann', email: 'ann@example.com' };

  it('frees an account locked out under any spelling of its names, and by its id', async () => {
    await failLogins(10, HOME, ' Ann@Example.COM ');
    await failLogins(10, HOME, 'ANN');
    await failAccountLogins(10, AWAY);
    await limits.clearAccount(ann);
    await expect(limits.admitLogin(HOME, 'ann@example.com')).resolves.toHaveProperty('windows');
    await expect(limits.admitLogin(HOME, 'ann')).resolves.toHaveProperty('windows');
    await expect(limits.admitAccount(AWAY, 7)).resolves.toHaveProperty('windows');
  });

  it("frees an account's wrong current and contest passwords", async () => {
    for (let i = 0; i < 10; i++) {
      await limits.admitPasswordChange(HOME, 7);
      await limits.admitContestPassword(HOME, 7, 1);
    }
    await limits.clearAccount(ann);
    await expect(limits.admitPasswordChange(HOME, 7)).resolves.toHaveProperty('windows');
    await expect(limits.admitContestPassword(AWAY, 7, 1)).resolves.toHaveProperty('windows');
  });

  it("leaves an account's address counts alone", async () => {
    for (let i = 0; i < 299; i++) await limits.admitLogin(HOME, `student${i}`);
    await limits.admitLogin(HOME, 'ann');
    await limits.clearAccount(ann);
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(loginRefused('10 minutes'));
  });

  it('leaves other accounts alone', async () => {
    await failLogins(10, HOME, 'bob');
    await limits.clearAccount(ann);
    await expect(limits.admitLogin(HOME, 'bob')).rejects.toThrow(loginRefused('15 minutes'));
  });

  it('takes back nothing from a window started after the attempt was counted', async () => {
    const login = await limits.admitLogin(HOME, 'ann');
    const admitted = await limits.admitAccount(HOME, 7);
    await limits.clearAccount(ann);
    t = 1;
    // A full window of failures to account 7 from other addresses, started after the reset.
    for (let i = 1; i <= 100; i++) await limits.admitAccount(`192.0.2.${i}`, 7);
    // The attempt from before the reset ends in a server error: there is nothing of it to take back.
    await limits.loginAborted(HOME, 'ann', login, { id: 7, admitted });
    await expect(limits.admitAccount(AWAY, 7)).rejects.toThrow(loginRefused('60 minutes'));
  });

  it("takes back an aborted login's counts by name only from the windows its name was counted in", async () => {
    const login = await limits.admitLogin(HOME, 'ann');
    // While the account is looked up, it is cleared, and ten failures by name fill a new window.
    t = 1;
    await limits.clearAccount(ann);
    t = 2;
    await failLogins(10, HOME, 'ann');
    t = 3;
    const account = await limits.admitAccount(HOME, 7);
    await limits.loginAborted(HOME, 'ann', login, { id: 7, admitted: account });
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(loginRefused('15 minutes'));
  });

  it('takes back a count from the window it went into, though a later attempt opened that window', async () => {
    t = 10;
    await limits.admitLogin(HOME, 'ann');
    // This attempt read the clock before the one above, but was counted after it.
    t = 5;
    const login = await limits.admitLogin(HOME, 'ann');
    await limits.loginAborted(HOME, 'ann', login);
    t = 20;
    await failLogins(9, HOME, 'ann');
    await expect(limits.admitLogin(HOME, 'ann')).rejects.toThrow(loginRefused('15 minutes'));
  });

  it('leaves alone failures from this address in a window opened after the account was cleared, when a login succeeds', async () => {
    const login = await limits.admitLogin(HOME, 'ann');
    const account = await limits.admitAccount(HOME, 7);
    // While the password is checked, the account is cleared, and ten failures from this address fill a new window.
    await limits.clearAccount(ann);
    await failAccountLogins(10, HOME);
    await limits.loginSucceeded(HOME, 'ann', login, { id: 7, admitted: account });
    await expect(limits.admitAccount(HOME, 7)).rejects.toThrow(loginRefused('15 minutes'));
  });

  it('leaves alone wrong current passwords in a window opened after the account was cleared, when a change succeeds', async () => {
    const admitted = await limits.admitPasswordChange(HOME, 7);
    await limits.clearAccount(ann);
    for (let i = 0; i < 10; i++) await limits.admitPasswordChange(HOME, 7);
    await limits.passwordChangeSucceeded(HOME, 7, admitted);
    await expect(limits.admitPasswordChange(HOME, 7)).rejects.toThrow(TooManyRequestsError);
  });

  it('leaves alone wrong contest passwords in a window opened after the account was cleared, when one is right', async () => {
    const admitted = await limits.admitContestPassword(HOME, 7, 1);
    await limits.clearAccount(ann);
    for (let i = 0; i < 10; i++) await limits.admitContestPassword(AWAY, 7, 1);
    await limits.contestPasswordSucceeded(HOME, 7, 1, admitted);
    await expect(limits.admitContestPassword(AWAY, 7, 1)).rejects.toThrow(TooManyRequestsError);
  });

  it('clearAll frees addresses and accounts alike', async () => {
    for (let i = 0; i < 100; i++) await limits.admitRegistration(HOME);
    await failAccountLogins(10, AWAY);
    await limits.clearAll();
    await expect(limits.admitRegistration(HOME)).resolves.toHaveProperty('windows');
    await expect(limits.admitAccount(AWAY, 7)).resolves.toHaveProperty('windows');
  });

  it('sweep deletes only the counts whose window ended', async () => {
    await limits.admitRegistration(HOME);
    t = 60 * MINUTE - 1;
    await limits.sweep();
    expect(await store.clearAll()).toBe(1);
    await limits.admitRegistration(HOME);
    t += 60 * MINUTE;
    await limits.sweep();
    expect(await store.clearAll()).toBe(0);
  });
});

describe('AuthLimits state', () => {
  it('keeps no counts of its own: a new instance on the same store refuses alike', async () => {
    await failLogins(10, HOME, 'ann');
    const restarted = new AuthLimits(store);
    await expect(restarted.admitLogin(HOME, 'ann')).rejects.toThrow(loginRefused('15 minutes'));
  });
});

describe('AuthLimits sweeping', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('deletes the counts whose window ended every ten minutes while the module runs', async () => {
    vi.useFakeTimers();
    await limits.admitRegistration(HOME);
    limits.onModuleInit();
    t = 60 * MINUTE;
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    limits.onModuleDestroy();
    expect(await store.clearAll()).toBe(0);
  });

  it('stops sweeping once the module is destroyed', async () => {
    vi.useFakeTimers();
    limits.onModuleInit();
    limits.onModuleDestroy();
    await limits.admitRegistration(HOME);
    t = 60 * MINUTE;
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(await store.clearAll()).toBe(1);
  });

  it('skips its turn while the last sweep is still going', async () => {
    vi.useFakeTimers();
    const deleteExpired = vi.spyOn(store, 'deleteExpired').mockReturnValueOnce(new Promise(() => undefined));
    limits.onModuleInit();
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    limits.onModuleDestroy();
    expect(deleteExpired).toHaveBeenCalledTimes(1);
  });

  it('keeps no more counts by name than its cap, leaving counts by address and account id', async () => {
    const capped = new AuthLimits(store, { maxNameCounts: 0 });
    // Two counts by name, one by address, two by account id.
    await capped.admitLogin(HOME, 'ann');
    await capped.admitAccount(HOME, 7);
    await capped.sweep();
    expect(await store.clearAll()).toBe(3);
  });

  it('logs a sweep that fails and keeps sweeping', async () => {
    vi.useFakeTimers();
    const deleteExpired = vi.spyOn(store, 'deleteExpired').mockRejectedValueOnce(new Error('connection lost'));
    limits.onModuleInit();
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    limits.onModuleDestroy();
    expect([deleteExpired.mock.calls.length, warn.mock.calls[0]?.[0]]).toEqual([
      2,
      'Could not delete expired rate-limit counts: connection lost',
    ]);
  });
});

describe('AuthLimits take-backs that fail', () => {
  const takeBacks: [string, (limits: AuthLimits) => Promise<void>][] = [
    [
      'loginSucceeded',
      async (limits) => {
        const login = await limits.admitLogin(HOME, 'ann');
        const admitted = await limits.admitAccount(HOME, 7);
        await limits.loginSucceeded(HOME, 'ann', login, { id: 7, admitted });
      },
    ],
    ['loginAborted', async (limits) => limits.loginAborted(HOME, 'ann', await limits.admitLogin(HOME, 'ann'))],
    ['registrationFailed', async (limits) => limits.registrationFailed(HOME, await limits.admitRegistration(HOME))],
    [
      'passwordChangeSucceeded',
      async (limits) => limits.passwordChangeSucceeded(HOME, 7, await limits.admitPasswordChange(HOME, 7)),
    ],
    [
      'contestPasswordSucceeded',
      async (limits) => limits.contestPasswordSucceeded(HOME, 7, 1, await limits.admitContestPassword(HOME, 7, 1)),
    ],
  ];

  it.each(takeBacks)('%s logs the failure instead of throwing it', async (_, takeBack) => {
    vi.spyOn(store, 'takeBack').mockRejectedValue(new Error('connection lost'));
    await takeBack(limits);
    expect(warn).toHaveBeenCalledWith('Could not take back rate-limit counts: connection lost');
  });

  it.each(takeBacks)('%s asks the store once, so it holds one connection', async (_, takeBack) => {
    const asked = vi.spyOn(store, 'takeBack');
    await takeBack(limits);
    expect(asked).toHaveBeenCalledTimes(1);
  });
});

describe('AuthLimits names', () => {
  it('keeps no name a login gave as it was typed, in case it was a password', async () => {
    const admitted = vi.spyOn(store, 'admit');
    const takenBack = vi.spyOn(store, 'takeBack');
    const login = await limits.admitLogin(HOME, ' Hunter2-Secret ');
    await limits.loginAborted(HOME, ' Hunter2-Secret ', login);
    expect(JSON.stringify([admitted.mock.calls, takenBack.mock.calls])).not.toMatch(/hunter2-secret/i);
  });
});
