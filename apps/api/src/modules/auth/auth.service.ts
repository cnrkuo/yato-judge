import { Injectable } from '@nestjs/common';
import { type Session, UserLevel } from '@yato/contract';
import { type Actor, GUEST, requireLogin, toActor } from '../../common/actor.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../../common/crypto.js';
import { isUniqueViolation } from '../../common/database-errors.js';
import { ConflictError, ForbiddenError, TooManyRequestsError, UnauthorizedError } from '../../common/errors.js';
import { config } from '../../config.js';
import { UserRepository, type UserRow } from '../user/user.repository.js';
import { AuthLimits, type CountedAccount } from './auth-limits.js';
import { IpGate } from './ip-gate.js';
import { SessionRepository, type SessionUse } from './session.repository.js';
import { describeUserAgent } from './user-agent.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * How old the record of a session's last use gets before another use renews
 * it. A session whose record is younger counts as active.
 */
export const SESSION_ACTIVE_MS = 5 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly limits: AuthLimits,
    private readonly gate: IpGate,
  ) {}

  async register(input: { email: string; username: string; password: string }, address: string, userAgent?: string) {
    const admitted = await this.limits.admitRegistration(address);
    let user: UserRow;
    try {
      const taken = await this.users.registrationClash(input.email, input.username);
      if (taken) {
        throw new ConflictError(
          `This ${taken} is already registered`,
          taken === 'email'
            ? { key: 'register_email_taken', params: {} }
            : { key: 'register_username_taken', params: {} },
        );
      }

      user = await this.users.register({
        email: input.email,
        username: input.username,
        passwordHash: await hashPassword(input.password),
      });
    } catch (error) {
      // No account was made, so the registration does not count.
      await this.limits.registrationFailed(address, admitted);
      // Registered by another request since the check: the unique index refused it.
      if (isUniqueViolation(error)) {
        throw new ConflictError('This e-mail or username is already registered', {
          key: 'register_taken',
          params: {},
        });
      }
      throw error;
    }
    return this.openSession(user, sessionUse(address, userAgent));
  }

  async login(input: { identifier: string; password: string }, address: string, userAgent?: string) {
    // Counted as a failed login until the password proves right.
    const login = await this.limits.admitLogin(address, input.identifier);
    let user: UserRow | undefined;
    // The account the attempt was counted under by its id, once that count went through.
    let account: CountedAccount | undefined;
    try {
      user = await this.users.findByIdentifier(input.identifier);
      // And under the account's id, whichever of its names was given.
      if (user) account = { id: user.id, admitted: await this.limits.admitAccount(address, user.id) };
      if (!user || !account || !(await verifyPassword(input.password, user.passwordHash))) {
        throw new UnauthorizedError('Wrong e-mail, username or password', {
          key: 'login_wrong_credentials',
          params: {},
        });
      }
    } catch (error) {
      // A server error says nothing about the password: the attempt is not a
      // failed login. A wrong password or a refusal keeps its count.
      if (!(error instanceof UnauthorizedError || error instanceof TooManyRequestsError)) {
        await this.limits.loginAborted(address, input.identifier, login, account);
      }
      throw error;
    }
    await this.limits.loginSucceeded(address, input.identifier, login, account);
    if (user.level <= UserLevel.BANNED) {
      throw new ForbiddenError('This account has been banned', { key: 'login_banned', params: {} });
    }
    // The password was right; the IP restriction may still keep the account on its own machine.
    if (!(await this.gate.check(user, address))) {
      throw new ForbiddenError('This account can only be used from its assigned computer.', {
        key: 'login_wrong_computer',
        params: {},
      });
    }
    return this.openSession(user, sessionUse(address, userAgent));
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.sessions.delete(sha256(token));
  }

  /**
   * Resolves a bearer token to an actor; unknown tokens resolve to the guest.
   * So does a session away from the account's allowed addresses while
   * the IP restriction is on. The session stays: it counts again once the
   * restriction is off, or back at the assigned computer.
   *
   * A session that does count gets its use recorded, at most once every
   * `SESSION_ACTIVE_MS`.
   */
  async resolve(token: string | undefined, address: string, userAgent?: string): Promise<Actor> {
    if (!token) return GUEST;
    const tokenHash = sha256(token);
    const session = await this.sessions.find(tokenHash);
    if (!session) return GUEST;
    const { user, lastActiveAt } = session;
    if (!(await this.gate.check(user, address))) return GUEST;
    const olderThan = new Date(Date.now() - SESSION_ACTIVE_MS);
    if (!lastActiveAt || lastActiveAt <= olderThan) {
      // Awaited, so that a list of sessions read next is up to date. A failure
      // costs only the record: the user stays logged in.
      await this.sessions.recordUse(tokenHash, sessionUse(address, userAgent), olderThan).catch(() => undefined);
    }
    return toActor(user);
  }

  /** Where the actor's account is signed in, the session of `token` first. */
  async listSessions(actor: Actor, token: string | undefined): Promise<Session[]> {
    requireLogin(actor);
    const currentHash = token && sha256(token);
    const staleAt = new Date(Date.now() - SESSION_ACTIVE_MS);
    const listed = (await this.sessions.listByUser(actor.id)).map((row) => {
      const current = row.tokenHash === currentHash;
      return {
        id: row.id,
        current,
        active: current || (row.lastActiveAt !== null && row.lastActiveAt > staleAt),
        browser: row.browser,
        system: row.system,
        address: row.address,
        createdAt: row.createdAt.toISOString(),
        lastActiveAt: row.lastActiveAt?.toISOString() ?? null,
      };
    });
    // The sort is stable: the others stay in the order they came in.
    return listed.sort((a, b) => Number(b.current) - Number(a.current));
  }

  /** Ends one of the actor's own sessions; any other id does nothing and says nothing. */
  async endSession(actor: Actor, id: string): Promise<void> {
    requireLogin(actor);
    await this.sessions.deleteOwn(actor.id, id);
  }

  /** Ends every session of the actor, the current one included. */
  async endAllSessions(actor: Actor): Promise<void> {
    requireLogin(actor);
    await this.sessions.deleteByUser(actor.id);
  }

  private async openSession(user: UserRow, use: SessionUse) {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + config.sessionTtlDays * MS_PER_DAY);
    if (!(await this.sessions.create(sha256(token), user, expiresAt, use))) {
      throw new UnauthorizedError('Your password has just been changed; log in with the new one', {
        key: 'login_password_changed',
        params: {},
      });
    }
    void this.sessions.deleteExpired().catch(() => undefined);
    return { token, user: toActor(user) };
  }
}

function sessionUse(address: string, userAgent: string | undefined): SessionUse {
  return { address, ...describeUserAgent(userAgent) };
}
