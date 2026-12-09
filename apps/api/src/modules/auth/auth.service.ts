import { Injectable, Logger } from '@nestjs/common';
import { UserLevel } from '@yato/contract';
import { type Actor, GUEST, toActor } from '../../common/actor.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../../common/crypto.js';
import { isUniqueViolation } from '../../common/database-errors.js';
import { ConflictError, ForbiddenError, TooManyRequestsError, UnauthorizedError } from '../../common/errors.js';
import { config } from '../../config.js';
import { UserRepository, type UserRow } from '../user/user.repository.js';
import { AuthLimits, type CountedAccount } from './auth-limits.js';
import { IpGate } from './ip-gate.js';
import { SessionRepository } from './session.repository.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly limits: AuthLimits,
    private readonly gate: IpGate,
  ) {}

  async register(input: { email: string; username: string; password: string }, address: string) {
    const admitted = await this.limits.admitRegistration(address);
    let user: UserRow;
    try {
      const taken = await this.users.registrationClash(input.email, input.username);
      if (taken) throw new ConflictError(`This ${taken} is already registered`);

      user = await this.users.register({
        email: input.email,
        username: input.username,
        passwordHash: await hashPassword(input.password),
      });
    } catch (error) {
      // No account was made, so the registration does not count.
      await this.takeBack(() => this.limits.registrationFailed(address, admitted));
      // Registered by another request since the check: the unique index refused it.
      if (isUniqueViolation(error)) throw new ConflictError('This e-mail or username is already registered');
      throw error;
    }
    return this.openSession(user);
  }

  async login(input: { identifier: string; password: string }, address: string) {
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
        throw new UnauthorizedError('Wrong e-mail, username or password');
      }
    } catch (error) {
      // A server error says nothing about the password: the attempt is not a
      // failed login. A wrong password or a refusal keeps its count.
      if (!(error instanceof UnauthorizedError || error instanceof TooManyRequestsError)) {
        await this.takeBack(() => this.limits.loginAborted(address, input.identifier, login, account));
      }
      throw error;
    }
    const counted = account;
    await this.takeBack(() => this.limits.loginSucceeded(address, input.identifier, login, counted));
    if (user.level <= UserLevel.BANNED) throw new ForbiddenError('This account has been banned');
    // The password was right; the IP restriction may still keep the account on its own machine.
    if (!(await this.gate.check(user, address))) {
      throw new ForbiddenError('This account can only be used from its assigned computer.');
    }
    return this.openSession(user);
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.sessions.delete(sha256(token));
  }

  /**
   * Resolves a bearer token to an actor; unknown tokens resolve to the guest.
   * So does a session away from the account's allowed addresses while
   * the IP restriction is on. The session stays: it counts again once the
   * restriction is off, or back at the assigned computer.
   */
  async resolve(token: string | undefined, address: string): Promise<Actor> {
    if (!token) return GUEST;
    const user = await this.sessions.findUser(sha256(token));
    if (!user) return GUEST;
    return (await this.gate.check(user, address)) ? toActor(user) : GUEST;
  }

  /**
   * Takes back counts while another error, or a login whose password proved
   * right, is on its way. A failure here must not replace either: it is
   * logged, and the counts stay until their windows end.
   */
  private async takeBack(run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.logger.warn(
        `Could not take back rate-limit counts: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async openSession(user: UserRow) {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + config.sessionTtlDays * MS_PER_DAY);
    if (!(await this.sessions.create(sha256(token), user, expiresAt))) {
      throw new UnauthorizedError('Your password has just been changed; log in with the new one');
    }
    void this.sessions.deleteExpired().catch(() => undefined);
    return { token, user: toActor(user) };
  }
}
