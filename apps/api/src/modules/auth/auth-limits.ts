import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { ErrorDetail, ErrorKey } from '@yato/contract';
import { addressKey } from '../../common/client-address.js';
import { sha256 } from '../../common/crypto.js';
import { TooManyRequestsError } from '../../common/errors.js';
import type { RateLimitStore, RateRule, TakeBack } from './rate-limit.repository.js';

const MINUTE = 60_000;

/** How often the counts whose window ended are deleted. */
const SWEEP_INTERVAL_MS = 10 * MINUTE;

/**
 * Counts kept under names logins gave, at most, as the in-memory limiter
 * kept: anyone can make names up, and each adds rows. Past it, a sweep
 * forgets those whose windows end first. An account that exists is still
 * guarded by its counts under its id, which no cap touches.
 */
const MAX_NAME_COUNTS = 100_000;

/** The start of every subject of counts kept under a name (`nameSubject`). */
const NAME_SUBJECT_PREFIX = '["name",';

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
 * An admitted attempt, for taking back what it counted: only from the windows
 * it was counted in, never from another, as after an administrator cleared
 * the account.
 */
export interface Admission {
  /** The window each key was counted in (`Admitted.windows`). */
  readonly windows: ReadonlyMap<string, string>;
}

/** The account a login was counted under by its id (`admitAccount`), and that admission. */
export interface CountedAccount {
  id: number;
  admitted: Admission;
}

/** One count an attempt adds to, and the limit that count must stay under. */
interface Counter {
  /** The limit's name, for the log. */
  name: string;
  key: string;
  rule: RateRule;
  /** The account the count is about (`accountSubject`, `nameSubject`), so clearing the account clears it. */
  subject?: string;
}

/**
 * Decides when a login or a registration must wait, before any password is
 * hashed or account stored.
 *
 * The counts live in the database (`RateLimitStore`), so a restart keeps
 * them and every API instance shares them. Administrators clear an account's
 * counts with `clearAccount`, and the site owner every count with `clearAll`.
 *
 * A login is checked twice. `admitLogin`, before the account is looked up,
 * counts it under the name it gives: names of no account are limited too,
 * and refused alike. `admitAccount`, once the account is found, counts it
 * under the account's id: an e-mail address and a username name one account.
 *
 * An attempt is counted the moment it is admitted, as though it will count
 * (a login as a failure, a registration as a success), and taken back when it turns
 * out not to. Its outcome is only known after an `await`, so counting
 * afterwards would let parallel attempts all pass before any of them was
 * counted.
 *
 * A refused attempt is counted only on the limits that refused it; windows
 * are fixed, so this never makes a refusal last longer. The counts that would
 * have admitted it are left alone: a refused attempt never adds a key, and
 * never adds to an account's failures through another key, which would let
 * one refused address lock that account out everywhere.
 *
 * Taking counts back, or clearing them on a success, never throws: it runs
 * while another error is on its way to the caller, or once a password proved
 * right, and must replace neither. A failure is logged, and the counts stay
 * until their windows end. It touches only the windows its attempt was
 * counted in, never one opened since, as after an administrator cleared the
 * account.
 */
@Injectable()
export class AuthLimits implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthLimits.name);
  private sweeper?: ReturnType<typeof setInterval>;
  private sweeping = false;
  private readonly maxNameCounts: number;

  constructor(
    private readonly store: RateLimitStore,
    { maxNameCounts = MAX_NAME_COUNTS }: { maxNameCounts?: number } = {},
  ) {
    this.maxNameCounts = maxNameCounts;
  }

  /**
   * Counts a login attempt under the name it gives, provisionally as a
   * failure; throws when a limit is reached.
   */
  async admitLogin(address: string, identifier: string): Promise<Admission> {
    const login = loginKeys(address, identifier);
    const subject = nameSubject(login.name);
    return this.admit(
      [
        {
          name: 'failed logins per address and account',
          key: login.failuresHere,
          rule: FAILED_LOGINS_PER_ADDRESS_AND_ACCOUNT,
          subject,
        },
        { name: 'failed logins per account', key: login.failures, rule: FAILED_LOGINS_PER_ACCOUNT, subject },
        { name: 'logins per address', key: login.logins, rule: LOGINS_PER_ADDRESS },
      ],
      `a login to account ${JSON.stringify(login.name)} from ${login.client}`,
      loginRefused,
      'login_too_many',
    );
  }

  /**
   * Counts a login attempt under the id of the account its name was found
   * to be, provisionally as a failure; throws when a limit is reached.
   */
  async admitAccount(address: string, accountId: number): Promise<Admission> {
    const login = accountKeys(address, accountId);
    const subject = accountSubject(accountId);
    return this.admit(
      [
        {
          name: 'failed logins per address and account',
          key: login.failuresHere,
          rule: FAILED_LOGINS_PER_ADDRESS_AND_ACCOUNT,
          subject,
        },
        { name: 'failed logins per account', key: login.failures, rule: FAILED_LOGINS_PER_ACCOUNT, subject },
      ],
      `a login to account #${accountId} from ${login.client}`,
      loginRefused,
      'login_too_many',
    );
  }

  /**
   * Clears the failures from this address to this account, under its name
   * and its id, and takes back the ones `admitLogin` (`login`) and
   * `admitAccount` (`account`) counted for the account, each from its own
   * windows. The login still counts toward the address's logins.
   */
  async loginSucceeded(address: string, identifier: string, login: Admission, account: CountedAccount): Promise<void> {
    const byName = loginKeys(address, identifier);
    const byId = accountKeys(address, account.id);
    await this.takeBack([
      this.clear(byName.failuresHere, login),
      this.forgive(byName.failures, login),
      this.clear(byId.failuresHere, account.admitted),
      this.forgive(byId.failures, account.admitted),
    ]);
  }

  /**
   * Takes back the failures `admitLogin` counted (`login`) for an attempt
   * that ended in a server error, which says nothing about the password, and
   * the ones `admitAccount` counted, if it did (`account`), each from its own
   * windows. The login still counts toward the address's logins.
   */
  async loginAborted(address: string, identifier: string, login: Admission, account?: CountedAccount): Promise<void> {
    const byName = loginKeys(address, identifier);
    const takeBacks: TakeBack[][] = [this.forgive(byName.failuresHere, login), this.forgive(byName.failures, login)];
    if (account) {
      const byId = accountKeys(address, account.id);
      takeBacks.push(this.forgive(byId.failuresHere, account.admitted), this.forgive(byId.failures, account.admitted));
    }
    await this.takeBack(takeBacks);
  }

  /** Provisionally counts a registration as a success; throws when the address reached its limit. */
  async admitRegistration(address: string): Promise<Admission> {
    const client = addressKey(address);
    return this.admit(
      [{ name: 'registrations per address', key: registrationsKey(client), rule: REGISTRATIONS_PER_ADDRESS }],
      `a registration from ${client}`,
      (wait) => `Too many accounts were registered from your network; try again in ${wait}.`,
      'register_too_many',
    );
  }

  /** Takes back the registration `admitRegistration` counted: no account was made. */
  async registrationFailed(address: string, admitted: Admission): Promise<void> {
    await this.takeBack([this.forgive(registrationsKey(addressKey(address)), admitted)]);
  }

  /**
   * Counts a try at the current password before it is changed, provisionally
   * as a wrong one; throws when a limit is reached. The limits are those of
   * logins but counted apart. The one per address matters most: whoever holds
   * a stolen session must not keep the owner from changing the password.
   */
  async admitPasswordChange(address: string, accountId: number): Promise<Admission> {
    const change = passwordKeys(address, accountId);
    const subject = accountSubject(accountId);
    return this.admit(
      [
        {
          name: 'wrong passwords per address and account',
          key: change.failuresHere,
          rule: FAILED_LOGINS_PER_ADDRESS_AND_ACCOUNT,
          subject,
        },
        { name: 'wrong passwords per account', key: change.failures, rule: FAILED_LOGINS_PER_ACCOUNT, subject },
        { name: 'password changes per address', key: change.tries, rule: LOGINS_PER_ADDRESS },
      ],
      `a password change of account #${accountId} from ${change.client}`,
      attemptRefused,
      'too_many_attempts',
    );
  }

  /** The current password was right: clears and takes back what `admitPasswordChange` counted as wrong. */
  async passwordChangeSucceeded(address: string, accountId: number, admitted: Admission): Promise<void> {
    const change = passwordKeys(address, accountId);
    await this.takeBack([this.clear(change.failuresHere, admitted), this.forgive(change.failures, admitted)]);
  }

  /**
   * Counts a try at a contest's registration password, provisionally as a
   * wrong one; throws when a limit is reached.
   */
  async admitContestPassword(address: string, accountId: number, contestId: number): Promise<Admission> {
    const guess = contestKeys(address, accountId, contestId);
    return this.admit(
      [
        {
          name: 'wrong contest passwords per account',
          key: guess.byAccount,
          rule: WRONG_CONTEST_PASSWORDS_PER_ACCOUNT,
          subject: accountSubject(accountId),
        },
        {
          name: 'wrong contest passwords per address',
          key: guess.byAddress,
          rule: WRONG_CONTEST_PASSWORDS_PER_ADDRESS,
        },
      ],
      `a registration for contest #${contestId} by account #${accountId} from ${guess.client}`,
      attemptRefused,
      'too_many_attempts',
    );
  }

  /** The contest password was right: takes back what `admitContestPassword` counted as wrong. */
  async contestPasswordSucceeded(
    address: string,
    accountId: number,
    contestId: number,
    admitted: Admission,
  ): Promise<void> {
    const guess = contestKeys(address, accountId, contestId);
    await this.takeBack([this.clear(guess.byAccount, admitted), this.forgive(guess.byAddress, admitted)]);
  }

  /**
   * Forgets every count kept on the account, under its id and both its names,
   * from any address: its failed logins and wrong passwords. Counts by address
   * alone stay.
   */
  async clearAccount(account: { id: number; username: string; email: string }): Promise<void> {
    await this.store.clearSubjects([
      accountSubject(account.id),
      nameSubject(normalName(account.username)),
      nameSubject(normalName(account.email)),
    ]);
  }

  /** Forgets every count, those by address included. */
  async clearAll(): Promise<void> {
    await this.store.clearAll();
  }

  /**
   * Deletes the counts whose window ended every `SWEEP_INTERVAL_MS`, whether
   * or not anyone logs in: names made up by anyone add rows, and a site under
   * attack may see no successful login for a long time.
   */
  onModuleInit(): void {
    this.sweeper = setInterval(() => {
      // A sweep still going, as when the database stalls, is not joined by another.
      if (this.sweeping) return;
      this.sweeping = true;
      void this.sweep().finally(() => {
        this.sweeping = false;
      });
    }, SWEEP_INTERVAL_MS);
    this.sweeper.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.sweeper);
  }

  /**
   * Deletes the counts whose window ended, and the counts by name past
   * `MAX_NAME_COUNTS`; a failure is logged, and the next sweep tries again.
   */
  async sweep(): Promise<void> {
    try {
      await this.store.deleteExpired();
      await this.store.trimSubjects(NAME_SUBJECT_PREFIX, this.maxNameCounts);
    } catch (error) {
      this.logger.warn(
        `Could not delete expired rate-limit counts: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Takes back every one of `takeBacks` in one call to the store, so one
   * connection per attempt; a failure is logged, not thrown.
   */
  private async takeBack(takeBacks: TakeBack[][]): Promise<void> {
    const steps = takeBacks.flat();
    if (steps.length === 0) return;
    try {
      await this.store.takeBack(steps);
    } catch (error) {
      this.logger.warn(
        `Could not take back rate-limit counts: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Takes back one count of `key` that the `admitted` attempt counted, if it counted one. */
  private forgive(key: string, admitted: Admission): TakeBack[] {
    const window = admitted.windows.get(key);
    return window === undefined ? [] : [{ key, window }];
  }

  /** Clears `key` while it is still in the window the `admitted` attempt was counted in. */
  private clear(key: string, admitted: Admission): TakeBack[] {
    const window = admitted.windows.get(key);
    return window === undefined ? [] : [{ key, window, clear: true }];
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
  private async admit(
    counters: Counter[],
    attempt: string,
    message: (wait: string) => string,
    key: ErrorKey,
  ): Promise<Admission> {
    const { refused: refusals, windows } = await this.store.admit(counters);
    if (refusals.length === 0) return { windows };
    const reached = refusals.flatMap((refusal) => {
      const counter = counters.find(({ key }) => key === refusal.key);
      return counter ? [{ ...counter, ...refusal }] : [];
    });
    if (reached.some(({ count, rule }) => count === rule.limit + 1)) {
      this.logger.warn(`Refused ${attempt} (limit reached: ${reached.map(({ name }) => name).join(', ')})`);
    }
    const waitMs = Math.max(...refusals.map((refusal) => refusal.waitMs));
    throw new TooManyRequestsError(message(inMinutes(waitMs)), {
      key,
      params: { minutes: Math.ceil(waitMs / MINUTE) },
    } as ErrorDetail);
  }
}

/**
 * The keys a login attempt is counted under. JSON keeps composite keys
 * apart, whatever an account name holds.
 */
function loginKeys(address: string, identifier: string) {
  const client = addressKey(address);
  const name = normalName(identifier);
  const account = nameDigest(name);
  return {
    client,
    name,
    failuresHere: JSON.stringify(['failed logins', client, account]),
    failures: JSON.stringify(['failed logins', account]),
    logins: JSON.stringify(['logins', client]),
  };
}

/** A name a login gives, as it is counted: trimmed and in lowercase. */
function normalName(identifier: string): string {
  return identifier.trim().toLowerCase();
}

/**
 * What the database keeps of a name a login gave: its SHA-256, never the
 * name. Someone may type a password into the name field, and the counts, and
 * any backup taken meanwhile, must not keep it as typed.
 */
function nameDigest(name: string): string {
  return sha256(name);
}

/** The keys a login to an existing account is counted under. */
function accountKeys(address: string, accountId: number) {
  const client = addressKey(address);
  return {
    client,
    failuresHere: JSON.stringify(['failed logins', client, accountId]),
    failures: JSON.stringify(['failed logins', accountId]),
  };
}

/** The keys a try at the current password is counted under. */
function passwordKeys(address: string, accountId: number) {
  const client = addressKey(address);
  return {
    client,
    failuresHere: JSON.stringify(['wrong passwords', client, accountId]),
    failures: JSON.stringify(['wrong passwords', accountId]),
    tries: JSON.stringify(['password changes', client]),
  };
}

/** The keys a try at a contest password is counted under. */
function contestKeys(address: string, accountId: number, contestId: number) {
  const client = addressKey(address);
  return {
    client,
    byAccount: JSON.stringify(['contest password', contestId, accountId]),
    byAddress: JSON.stringify(['contest password', contestId, client]),
  };
}

/** The subject of the counts kept under an account's id. */
function accountSubject(accountId: number): string {
  return JSON.stringify(['account', accountId]);
}

/** The subject of the counts kept under a name a login gave (`normalName`). */
function nameSubject(name: string): string {
  return JSON.stringify(['name', nameDigest(name)]);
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
