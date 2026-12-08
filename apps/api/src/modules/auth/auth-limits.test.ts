import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { TooManyRequestsError } from '../../common/errors.js';
import { RateLimiter } from '../../common/rate-limiter.js';
import { AuthLimits } from './auth-limits.js';

const MINUTE = 60_000;
const HOME = '203.0.113.7';
const AWAY = '198.51.100.9';

const loginRefused = (wait: string) => new TooManyRequestsError(`Too many login attempts; try again in ${wait}.`);
const registrationRefused = (wait: string) =>
  new TooManyRequestsError(`Too many accounts were registered from your network; try again in ${wait}.`);

let t: number;
let limits: AuthLimits;
let warn: MockInstance<Logger['warn']>;

/** Limits on a clock the test sets; `maxEntries` bounds the limiter that counts by name and address. */
function limitsWith({ maxEntries }: { maxEntries?: number } = {}) {
  return new AuthLimits(new RateLimiter({ now: () => t, maxEntries }), new RateLimiter({ now: () => t }));
}

beforeEach(() => {
  t = 0;
  limits = limitsWith();
  // Refusals log warn lines: kept out of the test output, and checked where it matters.
  warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** `count` login attempts that fail: a failure needs no call after `admitLogin`. */
function failLogins(count: number, address: string, identifier: string) {
  for (let i = 0; i < count; i++) limits.admitLogin(address, identifier);
}

/** `count` failed logins to account 7, found under `identifier`: they pass both checks. */
function failAccountLogins(count: number, address: string, identifier = 'ann') {
  for (let i = 0; i < count; i++) {
    limits.admitLogin(address, identifier);
    limits.admitAccount(address, 7);
  }
}

describe('AuthLimits logins', () => {
  it('refuses the 11th failed login to an account from one address', () => {
    failLogins(10, HOME, 'ann');
    expect(() => limits.admitLogin(HOME, 'ann')).toThrow(loginRefused('15 minutes'));
  });

  it('still admits other addresses to that account', () => {
    failLogins(10, HOME, 'ann');
    expect(() => limits.admitLogin(HOME, 'ann')).toThrow(TooManyRequestsError);
    expect(() => limits.admitLogin(AWAY, 'ann')).not.toThrow();
  });

  it('treats the account name without regard to case or surrounding spaces', () => {
    failLogins(10, HOME, ' Ann');
    expect(() => limits.admitLogin(HOME, 'ann')).toThrow(loginRefused('15 minutes'));
  });

  it("clears an address's failures on a successful login", () => {
    failLogins(9, HOME, 'ann');
    limits.admitLogin(HOME, 'ann');
    limits.loginSucceeded(HOME, 'ann', 7);
    failLogins(9, HOME, 'ann');
    expect(() => limits.admitLogin(HOME, 'ann')).not.toThrow();
  });

  it('refuses an account after 100 failures from any addresses', () => {
    for (let i = 1; i <= 100; i++) failLogins(1, `192.0.2.${i}`, 'ann');
    expect(() => limits.admitLogin(HOME, 'ann')).toThrow(loginRefused('60 minutes'));
  });

  it('admits a classroom behind one address', () => {
    expect(() => {
      for (let i = 0; i < 100; i++) {
        failLogins(2, HOME, `student${i}`);
        limits.admitLogin(HOME, `student${i}`);
        limits.loginSucceeded(HOME, `student${i}`, i);
      }
    }).not.toThrow();
  });

  it('caps one address at 300 logins in 10 minutes', () => {
    for (let i = 0; i < 300; i++) {
      limits.admitLogin(HOME, `student${i}`);
      limits.loginSucceeded(HOME, `student${i}`, i);
    }
    expect(() => limits.admitLogin(HOME, 'student300')).toThrow(loginRefused('10 minutes'));
    t = 10 * MINUTE;
    expect(() => limits.admitLogin(HOME, 'student301')).not.toThrow();
  });

  it('counts an IPv6 /64 as one address', () => {
    for (let i = 1; i <= 10; i++) failLogins(1, `2001:db8::${i.toString(16)}`, 'ann');
    expect(() => limits.admitLogin('2001:db8::ffff', 'ann')).toThrow(loginRefused('15 minutes'));
  });

  it('does not count refused attempts against the account', () => {
    failLogins(10, HOME, 'ann');
    for (let i = 10; i < 100; i++) expect(() => limits.admitLogin(HOME, 'ann')).toThrow(TooManyRequestsError);
    // Only the 10 admitted attempts count as failures for ann.
    expect(() => limits.admitLogin(AWAY, 'ann')).not.toThrow();
  });

  it('keeps counting the key that refuses', () => {
    // Room for four keys: each admitted login below adds three new ones, so
    // (HOME, ann) is evicted unless the refusals keep it recently counted.
    limits = limitsWith({ maxEntries: 4 });
    failLogins(10, HOME, 'ann');
    for (let i = 1; i <= 3; i++) {
      expect(() => limits.admitLogin(HOME, 'ann')).toThrow(TooManyRequestsError);
      limits.admitLogin(`192.0.2.${i}`, `student${i}`);
    }
    expect(() => limits.admitLogin(HOME, 'ann')).toThrow(TooManyRequestsError);
  });

  it('names the longest wait when several limits are reached', () => {
    failLogins(10, HOME, 'ann');
    t = 5 * MINUTE;
    for (let i = 1; i <= 90; i++) failLogins(1, `192.0.2.${i}`, 'ann');
    // (HOME, ann) is free again in 10 minutes, but ann's window started at 0.
    expect(() => limits.admitLogin(HOME, 'ann')).toThrow(loginRefused('55 minutes'));
  });

  it('rounds the wait up to whole minutes', () => {
    failLogins(10, HOME, 'ann');
    t = 14 * MINUTE + 1;
    expect(() => limits.admitLogin(HOME, 'ann')).toThrow(loginRefused('1 minute'));
  });

  it('logs the first refusal in one warn line naming the limit, the address and the account', () => {
    failLogins(10, HOME, ' Ann');
    expect(warn).not.toHaveBeenCalled();
    expect(() => limits.admitLogin(HOME, 'ann')).toThrow(TooManyRequestsError);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Refused a login to account "ann" from 203.0.113.7 (limit reached: failed logins per address and account)',
    );
  });

  it('logs only the first refusal by a limit in each of its windows', () => {
    failLogins(10, HOME, 'ann');
    for (let i = 0; i < 2; i++) expect(() => limits.admitLogin(HOME, 'ann')).toThrow(TooManyRequestsError);
    expect(warn).toHaveBeenCalledOnce();
    t = 15 * MINUTE;
    failLogins(10, HOME, 'ann');
    expect(() => limits.admitLogin(HOME, 'ann')).toThrow(TooManyRequestsError);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('AuthLimits logins to an existing account', () => {
  it('refuses an account after 100 failures from any addresses, by its id', () => {
    for (let i = 1; i <= 100; i++) failAccountLogins(1, `192.0.2.${i}`, i % 2 ? 'ann' : 'ann@example.com');
    limits.admitLogin(HOME, 'ann');
    expect(() => limits.admitAccount(HOME, 7)).toThrow(loginRefused('60 minutes'));
  });

  it('keeps refusing an account however many made-up names flood the limiter', () => {
    limits = limitsWith({ maxEntries: 6 });
    for (let i = 1; i <= 100; i++) failAccountLogins(1, `192.0.2.${i}`);
    // Three new keys each: enough to push every count out of a limiter of six.
    for (let i = 1; i <= 50; i++) limits.admitLogin(`198.51.100.${i}`, `nobody${i}`);
    // The account's name is forgotten, but not the account.
    expect(() => limits.admitLogin(HOME, 'ann')).not.toThrow();
    expect(() => limits.admitAccount(HOME, 7)).toThrow(loginRefused('60 minutes'));
  });

  it('does not count refused attempts against the account', () => {
    failAccountLogins(10, HOME);
    for (let i = 10; i < 100; i++) expect(() => limits.admitAccount(HOME, 7)).toThrow(TooManyRequestsError);
    // Only the 10 admitted attempts count as failures for the account.
    expect(() => limits.admitAccount(AWAY, 7)).not.toThrow();
  });

  it("takes back only the account's failure a successful login counted", () => {
    for (let i = 1; i <= 99; i++) limits.admitAccount(`192.0.2.${i}`, 7);
    limits.admitAccount(HOME, 7);
    limits.loginSucceeded(HOME, 'ann', 7);
    // The 99 failures from elsewhere still count: one more is admitted, then none.
    expect(() => limits.admitAccount(AWAY, 7)).not.toThrow();
    expect(() => limits.admitAccount('192.0.2.200', 7)).toThrow(loginRefused('60 minutes'));
  });

  it('takes back the failures counted for a login aborted by a server error, and only those', () => {
    failAccountLogins(9, HOME);
    expect(() => {
      for (let i = 0; i < 10; i++) {
        limits.admitLogin(HOME, 'ann');
        limits.admitAccount(HOME, 7);
        limits.loginAborted(HOME, 'ann', 7);
      }
    }).not.toThrow();
    // Only the 9 failures count: the 10th is admitted, the 11th refused.
    expect(() => failAccountLogins(1, HOME)).not.toThrow();
    expect(() => limits.admitLogin(HOME, 'ann')).toThrow(loginRefused('15 minutes'));
    expect(() => limits.admitAccount(HOME, 7)).toThrow(loginRefused('15 minutes'));
  });

  it('still counts a login aborted by a server error toward its address', () => {
    for (let i = 0; i < 300; i++) {
      limits.admitLogin(HOME, `student${i}`);
      limits.loginAborted(HOME, `student${i}`);
    }
    expect(() => limits.admitLogin(HOME, 'student300')).toThrow(loginRefused('10 minutes'));
  });

  it('logs a refusal in one warn line naming the limit, the address and the account', () => {
    failAccountLogins(10, HOME);
    expect(() => limits.admitAccount(HOME, 7)).toThrow(TooManyRequestsError);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Refused a login to account #7 from 203.0.113.7 (limit reached: failed logins per address and account)',
    );
  });
});

describe('AuthLimits registrations', () => {
  it('refuses the 101st registration from one address in an hour, then admits again', () => {
    for (let i = 0; i < 100; i++) limits.admitRegistration(HOME);
    expect(() => limits.admitRegistration(HOME)).toThrow(registrationRefused('60 minutes'));
    t = 60 * MINUTE;
    expect(() => limits.admitRegistration(HOME)).not.toThrow();
  });

  it('takes back only the registration that failed', () => {
    for (let i = 0; i < 99; i++) limits.admitRegistration(HOME);
    limits.admitRegistration(HOME);
    limits.registrationFailed(HOME);
    // The 99 earlier registrations still count: one more is admitted, then none.
    expect(() => limits.admitRegistration(HOME)).not.toThrow();
    expect(() => limits.admitRegistration(HOME)).toThrow(registrationRefused('60 minutes'));
  });

  it('does not count a failed registration', () => {
    for (let i = 0; i < 150; i++) {
      limits.admitRegistration(HOME);
      limits.registrationFailed(HOME);
    }
    expect(() => limits.admitRegistration(HOME)).not.toThrow();
  });
});

describe('AuthLimits password changes', () => {
  /** `count` tries at account 7's current password that fail. */
  const guess = (count: number, address: string) => {
    for (let i = 0; i < count; i++) limits.admitPasswordChange(address, 7);
  };

  it('refuses the 11th wrong password from one address, leaving the account open from others', () => {
    guess(10, HOME);
    expect(() => limits.admitPasswordChange(HOME, 7)).toThrow(TooManyRequestsError);
    expect(() => limits.admitPasswordChange(AWAY, 7)).not.toThrow();
  });

  it('refuses the account after 100 wrong passwords spread over addresses', () => {
    for (let host = 1; host <= 10; host++) guess(10, `192.0.2.${host}`);
    expect(() => limits.admitPasswordChange(HOME, 7)).toThrow(TooManyRequestsError);
  });

  it('starts over after the right password', () => {
    guess(10, HOME);
    limits.passwordChangeSucceeded(HOME, 7);
    expect(() => guess(10, HOME)).not.toThrow();
  });

  it('does not count against logging in', () => {
    guess(10, HOME);
    expect(() => limits.admitAccount(HOME, 7)).not.toThrow();
  });
});

describe('AuthLimits contest passwords', () => {
  /** `count` wrong guesses by `accountId` at the password of `contestId`. */
  const guess = (count: number, accountId: number, contestId = 1, address = HOME) => {
    for (let i = 0; i < count; i++) limits.admitContestPassword(address, accountId, contestId);
  };

  it('refuses an account the 11th wrong password of a contest, from any address, but not of another contest', () => {
    guess(10, 7);
    expect(() => limits.admitContestPassword(AWAY, 7, 1)).toThrow(TooManyRequestsError);
    expect(() => limits.admitContestPassword(HOME, 7, 2)).not.toThrow();
  });

  it('refuses an address after 100 wrong passwords of a contest spread over accounts', () => {
    for (let accountId = 1; accountId <= 10; accountId++) guess(10, accountId);
    expect(() => limits.admitContestPassword(HOME, 11, 1)).toThrow(TooManyRequestsError);
    expect(() => limits.admitContestPassword(AWAY, 11, 1)).not.toThrow();
  });

  it('does not count right passwords against a classroom sharing one address', () => {
    for (let accountId = 1; accountId <= 200; accountId++) {
      limits.admitContestPassword(HOME, accountId, 1);
      limits.contestPasswordSucceeded(HOME, accountId, 1);
    }
    expect(() => limits.admitContestPassword(HOME, 201, 1)).not.toThrow();
  });
});
