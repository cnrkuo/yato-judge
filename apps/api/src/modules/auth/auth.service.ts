import { Injectable } from '@nestjs/common';
import { UserLevel } from '@yato/contract';
import { type Actor, GUEST, toActor } from '../../common/actor.js';
import { hashPassword, isLegacyHash, randomToken, sha256, verifyPassword } from '../../common/crypto.js';
import { ConflictError, ForbiddenError, TooManyRequestsError, UnauthorizedError } from '../../common/errors.js';
import { config } from '../../config.js';
import { UserRepository, type UserRow } from '../user/user.repository.js';
import { AuthLimits } from './auth-limits.js';
import { LabGate } from './lab-gate.js';
import { SessionRepository } from './session.repository.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly limits: AuthLimits,
    private readonly gate: LabGate,
  ) {}

  async register(input: { email: string; username: string; password: string }, address: string) {
    this.limits.admitRegistration(address);
    let user: UserRow;
    try {
      const taken = await this.users.registrationClash(input.email, input.username);
      if (taken) throw new ConflictError(`This ${taken} is already registered`);

      // The very first account becomes the site owner.
      const level = (await this.users.count()) === 0 ? UserLevel.ROOT : UserLevel.USER;
      user = await this.users.create({
        email: input.email,
        username: input.username,
        passwordHash: await hashPassword(input.password),
        level,
      });
    } catch (error) {
      // No account was made, so the registration does not count.
      this.limits.registrationFailed(address);
      throw error;
    }
    return this.openSession(user);
  }

  async login(input: { identifier: string; password: string }, address: string) {
    // Counted as a failed login until the password proves right.
    this.limits.admitLogin(address, input.identifier);
    let user: UserRow | undefined;
    try {
      user = await this.users.findByIdentifier(input.identifier);
      // And under the account's id, whichever of its names was given.
      if (user) this.limits.admitAccount(address, user.id);
      if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
        throw new UnauthorizedError('Wrong account or password');
      }
    } catch (error) {
      // A server error says nothing about the password: the attempt is not a
      // failed login. A wrong password or a refusal stands as counted.
      if (!(error instanceof UnauthorizedError || error instanceof TooManyRequestsError)) {
        this.limits.loginAborted(address, input.identifier, user?.id);
      }
      throw error;
    }
    this.limits.loginSucceeded(address, input.identifier, user.id);
    if (user.level <= UserLevel.BANNED) throw new ForbiddenError('This account has been banned');
    // The password was right; an exam held in the lab still keeps the account there.
    const { blockedBy } = await this.gate.check(user, address);
    if (blockedBy !== null) {
      throw new ForbiddenError(`During ${blockedBy}, this account can only be used in the computer lab.`);
    }
    // Accounts imported from the PHP system upgrade to the current scheme on first login.
    if (isLegacyHash(user.passwordHash)) {
      await this.users.update(user.id, { passwordHash: await hashPassword(input.password) });
    }
    return this.openSession(user);
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.sessions.delete(sha256(token));
  }

  /**
   * Resolves a bearer token to an actor; unknown tokens resolve to the guest.
   * So does a session used outside the lab during an exam the user takes
   * part in. The session stays: it counts again once the exam is over.
   */
  async resolve(token: string | undefined, address: string): Promise<Actor> {
    if (!token) return GUEST;
    const user = await this.sessions.findUser(sha256(token));
    if (!user) return GUEST;
    const { blockedBy } = await this.gate.check(user, address);
    return blockedBy === null ? toActor(user) : GUEST;
  }

  private async openSession(user: UserRow) {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + config.sessionTtlDays * MS_PER_DAY);
    await this.sessions.create(sha256(token), user.id, expiresAt);
    void this.sessions.deleteExpired().catch(() => undefined);
    return { token, user: toActor(user) };
  }
}
