import { Inject, Injectable, Logger } from '@nestjs/common';
import { addressKey } from '../../common/client-address.js';
import { TooManyRequestsError } from '../../common/errors.js';
import { RateLimiter, type RateRule } from '../../common/rate-limiter.js';

const MINUTE = 60_000;

/** Failed logins to one account from one address; a successful login clears them. */
const FAILED_LOGINS_PER_ADDRESS_AND_ACCOUNT: RateRule = { limit: 10, windowMs: 15 * MINUTE };
/**
 * Failed logins to one account from any addresses: stops guessing spread over
 * many addresses. Set high, as anyone can use it up to lock the account out.
 */
const FAILED_LOGINS_PER_ACCOUNT: RateRule = { limit: 100, windowMs: 60 * MINUTE };
/**
 * Logins from one address, failed or not: bounds the password hashing one
 * address can cause, yet admits a classroom behind a single address.
 */
const LOGINS_PER_ADDRESS: RateRule = { limit: 300, windowMs: 10 * MINUTE };
/** Wrong passwords of one contest by one account. */
const WRONG_CONTEST_PASSWORDS_PER_ACCOUNT: RateRule = { limit: 10, windowMs: 15 * MINUTE };
/**
 * Wrong passwords of one contest from one address, whatever the account:
 * throwaway accounts add no tries, yet a classroom's typos fit.
 */
const WRONG_CONTEST_PASSWORDS_PER_ADDRESS: RateRule = { limit: 100, windowMs: 60 * MINUTE };
/** Accounts registered from one address. */
const REGISTRATIONS_PER_ADDRESS: RateRule = { limit: 100, windowMs: 60 * MINUTE };

/**
 * The `RateLimiter` that counts by account id: failed logins, and wrong
 * passwords (their own or a contest's) from those logged in. Only existing
 * accounts reach it, so names made up by anyone cannot push those counts out
 * of it.
 */
export const ACCOUNT_LIMITER = Symbol('ACCOUNT_LIMITER');

/** One count an attempt adds to, and the limit that count must stay under. */
interface Counter {
  /** The limit's name, for the log. */
  name: string;
  key: string;
  rule: RateRule;
}

/**
 * Decides when a login or a registration must wait, before any password is
 * hashed or account stored.
 *
 * A login is checked twice. `admitLogin`, before the account is looked up,
 * counts it under the name it gives: names of no account are limited too,
 * and refused alike. `admitAccount`, once the account is found, counts it
 * under the account's id, in a `RateLimiter` of its own (`ACCOUNT_LIMITER`):
 * an e-mail address and a username name one account, and no made-up name
 * ever reaches that limiter to push the account's counts out of it.
 *
 * An attempt is counted the moment it is admitted, as though it will count
 * (a login as a failure, a registration as a success), and taken back when it turns
 * out not to. Its outcome is only known after an `await`, so counting
 * afterwards would let parallel attempts all pass before any of them was
 * counted.
 *
 * A refused attempt is counted only on the limits that refused it. That keeps
 * the counts of an account under attack among the most recently counted, so a
 * flood of made-up keys cannot evict them from the `RateLimiter` while the
 * attack goes on; windows are fixed, so this never makes a refusal last
 * longer. The counts that would have admitted it are left alone: a refused
 * attempt never adds a key, and never adds to an account's failures through
 * another key, which would let one refused address lock that account out
 * everywhere.
 */
@Injectable()
export class AuthLimits {
  private readonly logger = new Logger(AuthLimits.name);

  constructor(
    private readonly limiter: RateLimiter,
    @Inject(ACCOUNT_LIMITER) private readonly accounts: RateLimiter,
  ) {}

  /**
   * Counts a login attempt under the name it gives, provisionally as a
   * failure; throws when a limit is reached.
   */
  admitLogin(address: string, identifier: string): void {
    const login = loginKeys(address, identifier);
    this.admit(
      this.limiter,
      [
        {
          name: 'failed logins per address and account',
          key: login.failuresHere,
          rule: FAILED_LOGINS_PER_ADDRESS_AND_ACCOUNT,
        },
        { name: 'failed logins per account', key: login.failures, rule: FAILED_LOGINS_PER_ACCOUNT },
        { name: 'logins per address', key: login.logins, rule: LOGINS_PER_ADDRESS },
      ],
      `a login to account ${JSON.stringify(login.account)} from ${login.client}`,
      loginRefused,
    );
  }

  /**
   * Counts a login attempt under the id of the account its name was found
   * to be, provisionally as a failure; throws when a limit is reached.
   */
  admitAccount(address: string, accountId: number): void {
    const login = accountKeys(address, accountId);
    this.admit(
      this.accounts,
      [
        {
          name: 'failed logins per address and account',
          key: login.failuresHere,
          rule: FAILED_LOGINS_PER_ADDRESS_AND_ACCOUNT,
        },
        { name: 'failed logins per account', key: login.failures, rule: FAILED_LOGINS_PER_ACCOUNT },
      ],
      `a login to account #${accountId} from ${login.client}`,
      loginRefused,
    );
  }

  /**
   * Clears the failures from this address to this account, under its name
   * and its id, and takes back the ones `admitLogin` and `admitAccount`
   * counted for the account. The login still counts toward the address's
   * logins.
   */
  loginSucceeded(address: string, identifier: string, accountId: number): void {
    const login = loginKeys(address, identifier);
    this.limiter.reset(login.failuresHere);
    this.limiter.forgive(login.failures);
    const account = accountKeys(address, accountId);
    this.accounts.reset(account.failuresHere);
    this.accounts.forgive(account.failures);
  }

  /**
   * Takes back the failures `admitLogin` counted for an attempt that ended in
   * a server error, which says nothing about the password, and the ones
   * `admitAccount` counted when the account was found (`accountId`). The
   * login still counts toward the address's logins.
   */
  loginAborted(address: string, identifier: string, accountId?: number): void {
    const login = loginKeys(address, identifier);
    this.limiter.forgive(login.failuresHere);
    this.limiter.forgive(login.failures);
    if (accountId === undefined) return;
    const account = accountKeys(address, accountId);
    this.accounts.forgive(account.failuresHere);
    this.accounts.forgive(account.failures);
  }

  /** Provisionally counts a registration as a success; throws when the address reached its limit. */
  admitRegistration(address: string): void {
    const client = addressKey(address);
    this.admit(
      this.limiter,
      [{ name: 'registrations per address', key: registrationsKey(client), rule: REGISTRATIONS_PER_ADDRESS }],
      `a registration from ${client}`,
      (wait) => `Too many accounts were registered from your network; try again in ${wait}.`,
    );
  }

  /** Takes back the registration `admitRegistration` counted: no account was made. */
  registrationFailed(address: string): void {
    this.limiter.forgive(registrationsKey(addressKey(address)));
  }

  /**
   * Counts a try at the current password before it is changed, provisionally
   * as a wrong one; throws when a limit is reached. The limits are those of
   * logins but counted apart. The one per address matters most: whoever holds
   * a stolen session must not keep the owner from changing the password.
   */
  admitPasswordChange(address: string, accountId: number): void {
    const change = passwordKeys(address, accountId);
    this.admit(
      this.accounts,
      [
        {
          name: 'wrong passwords per address and account',
          key: change.failuresHere,
          rule: FAILED_LOGINS_PER_ADDRESS_AND_ACCOUNT,
        },
        { name: 'wrong passwords per account', key: change.failures, rule: FAILED_LOGINS_PER_ACCOUNT },
        { name: 'password changes per address', key: change.tries, rule: LOGINS_PER_ADDRESS },
      ],
      `a password change of account #${accountId} from ${change.client}`,
      attemptRefused,
    );
  }

  /** The current password was right: clears and takes back what `admitPasswordChange` counted as wrong. */
  passwordChangeSucceeded(address: string, accountId: number): void {
    const change = passwordKeys(address, accountId);
    this.accounts.reset(change.failuresHere);
    this.accounts.forgive(change.failures);
  }

  /**
   * Counts a try at a contest's registration password, provisionally as a
   * wrong one; throws when a limit is reached.
   */
  admitContestPassword(address: string, accountId: number, contestId: number): void {
    const guess = contestKeys(address, accountId, contestId);
    this.admit(
      this.accounts,
      [
        {
          name: 'wrong contest passwords per account',
          key: guess.byAccount,
          rule: WRONG_CONTEST_PASSWORDS_PER_ACCOUNT,
        },
        {
          name: 'wrong contest passwords per address',
          key: guess.byAddress,
          rule: WRONG_CONTEST_PASSWORDS_PER_ADDRESS,
        },
      ],
      `a registration for contest #${contestId} by account #${accountId} from ${guess.client}`,
      attemptRefused,
    );
  }

  /** The contest password was right: takes back what `admitContestPassword` counted as wrong. */
  contestPasswordSucceeded(address: string, accountId: number, contestId: number): void {
    const guess = contestKeys(address, accountId, contestId);
    this.accounts.reset(guess.byAccount);
    this.accounts.forgive(guess.byAddress);
  }

  /**
   * Counts the attempt on every counter, unless some of them were already at
   * their limit: then it is refused and counted only on those. The message
   * names the longest wait among them: only then could the attempt go through.
   *
   * A refusal is logged only when it is the first by one of those limits in
   * its window, the one that takes its count past the limit: refusals cost
   * nothing to send, and every line logged stays on disk.
   */
  private admit(limiter: RateLimiter, counters: Counter[], attempt: string, message: (wait: string) => string): void {
    const reached = counters
      .map((counter) => ({ ...counter, wait: limiter.retryAfter(counter.key, counter.rule) }))
      .filter(({ wait }) => wait > 0);
    if (reached.length === 0) {
      for (const { key, rule } of counters) limiter.hit(key, rule);
      return;
    }
    const refusing = reached.map((counter) => ({ ...counter, count: limiter.hit(counter.key, counter.rule) }));
    if (refusing.some(({ count, rule }) => count === rule.limit + 1)) {
      this.logger.warn(`Refused ${attempt} (limit reached: ${reached.map(({ name }) => name).join(', ')})`);
    }
    throw new TooManyRequestsError(message(inMinutes(Math.max(...reached.map(({ wait }) => wait)))));
  }
}

/**
 * The keys a login attempt is counted under. JSON keeps composite keys
 * apart, whatever an account name holds.
 */
function loginKeys(address: string, identifier: string) {
  const client = addressKey(address);
  const account = identifier.trim().toLowerCase();
  return {
    client,
    account,
    failuresHere: JSON.stringify(['failed logins', client, account]),
    failures: JSON.stringify(['failed logins', account]),
    logins: JSON.stringify(['logins', client]),
  };
}

/** The keys a login to an existing account is counted under, in `ACCOUNT_LIMITER`. */
function accountKeys(address: string, accountId: number) {
  const client = addressKey(address);
  return {
    client,
    failuresHere: JSON.stringify(['failed logins', client, accountId]),
    failures: JSON.stringify(['failed logins', accountId]),
  };
}

/** The keys a try at the current password is counted under, in `ACCOUNT_LIMITER`. */
function passwordKeys(address: string, accountId: number) {
  const client = addressKey(address);
  return {
    client,
    failuresHere: JSON.stringify(['wrong passwords', client, accountId]),
    failures: JSON.stringify(['wrong passwords', accountId]),
    tries: JSON.stringify(['password changes', client]),
  };
}

/** The keys a try at a contest password is counted under, in `ACCOUNT_LIMITER`. */
function contestKeys(address: string, accountId: number, contestId: number) {
  const client = addressKey(address);
  return {
    client,
    byAccount: JSON.stringify(['contest password', contestId, accountId]),
    byAddress: JSON.stringify(['contest password', contestId, client]),
  };
}

function registrationsKey(client: string): string {
  return JSON.stringify(['registrations', client]);
}

function attemptRefused(wait: string): string {
  return `Too many attempts; try again in ${wait}.`;
}

function loginRefused(wait: string): string {
  return `Too many login attempts; try again in ${wait}.`;
}

/** A wait in whole minutes, rounded up: "1 minute", "15 minutes". */
function inMinutes(waitMs: number): string {
  const n = Math.ceil(waitMs / MINUTE);
  return `${n} minute${n === 1 ? '' : 's'}`;
}
