import { Injectable, Logger } from '@nestjs/common';
import { Language, parseNetwork, type SiteSettings, UserLevel } from '@yato/contract';
import { type Actor, requireAdmin } from '../../common/actor.js';
import { hashPassword, randomToken, sha256 } from '../../common/crypto.js';
import { isUniqueViolation } from '../../common/database-errors.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors.js';
import { type PageInput, pageOf } from '../../common/pagination.js';
import { AuthLimits } from '../auth/auth-limits.js';
import { IpGate } from '../auth/ip-gate.js';
import { SessionRepository } from '../auth/session.repository.js';
import { JudgeRepository, type JudgeRow } from '../judge/judge.repository.js';
import { type NewUser, UserRepository, type UserRow } from '../user/user.repository.js';
import { SiteSettingsRepository } from './site-settings.repository.js';

const LANGUAGES = new Set<string>(Object.values(Language));
const isLanguage = (id: string): id is Language => LANGUAGES.has(id);

/** A judge polls about once a second; silence for this long means it is gone. */
export const JUDGE_ONLINE_WITHIN_MS = 30_000;

/** Stores allowed addresses in normal form (`192.168.222.27/32`), without repeats, in the given order. */
const normalizeNetworks = (networks: readonly string[]): string[] => [
  ...new Set(networks.flatMap((text) => parseNetwork(text)?.cidr ?? [])),
];

/** Passwords hashed at once while importing: scrypt is slow on purpose. */
const HASHING_AT_ONCE = 8;

async function inBatches<T, R>(items: readonly T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += size) {
    results.push(...(await Promise.all(items.slice(start, start + size).map(run))));
  }
  return results;
}

export interface ImportedUser {
  username: string;
  email: string;
  password: string;
  allowedNetworks: string[];
}

function toJudge(row: JudgeRow, now = new Date()) {
  return {
    id: row.id,
    name: row.name,
    enabled: row.enabled,
    languages: row.languages.filter(isLanguage),
    online: row.lastSeenAt !== null && now.getTime() - row.lastSeenAt.getTime() < JUDGE_ONLINE_WITHIN_MS,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toAdminUser(user: UserRow) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    level: user.level as UserLevel,
    nickname: user.nickname,
    createdAt: user.createdAt.toISOString(),
    allowedNetworks: user.allowedNetworks,
  };
}

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly judges: JudgeRepository,
    private readonly settings: SiteSettingsRepository,
    private readonly gate: IpGate,
    private readonly limits: AuthLimits,
  ) {}

  /**
   * Clears the rate-limit counts kept on an account, so it can try again at
   * once. Only on one's own account or a lower-ranked one: clearing a peer's
   * or a superior's failed logins would let an administrator keep guessing
   * their password.
   */
  async resetUserRateLimits(actor: Actor, userId: number): Promise<void> {
    requireAdmin(actor);
    const target = await this.users.findById(userId);
    if (!target) throw new NotFoundError('User');
    if (target.id !== actor.id && target.level >= actor.level) {
      throw new ForbiddenError('You may only clear the rate limits of users ranked below you');
    }
    await this.limits.clearAccount(target);
    this.logger.log(`Account #${actor.id} cleared the rate limits of account #${target.id}`);
  }

  /** Clears every rate-limit count. The site owner only: it clears those on administrators too. */
  async resetAllRateLimits(actor: Actor): Promise<void> {
    requireAdmin(actor);
    if (actor.level < UserLevel.ROOT) throw new ForbiddenError('Only the site owner can clear every rate limit');
    await this.limits.clearAll();
    this.logger.log(`Account #${actor.id} cleared every rate limit`);
  }

  async listUsers(actor: Actor, input: PageInput & { search?: string }) {
    requireAdmin(actor);
    const { rows, total } = await this.users.list(input, input.search);
    return pageOf(rows.map(toAdminUser), total, input);
  }

  /** One account by username, for its admin page: exactly that account, not a search. */
  async getUser(actor: Actor, username: string) {
    requireAdmin(actor);
    const user = await this.users.findByUsername(username);
    if (!user) throw new NotFoundError('User');
    return toAdminUser(user);
  }

  /**
   * Admins may only manage accounts ranked below themselves and may not
   * promote anyone to their own rank or higher.
   */
  async setUserLevel(actor: Actor, userId: number, level: UserLevel): Promise<void> {
    requireAdmin(actor);
    const target = await this.users.findById(userId);
    if (!target) throw new NotFoundError('User');
    if (target.id === actor.id) throw new ForbiddenError('You cannot change your own level');
    if (target.level >= actor.level || level >= actor.level || level === UserLevel.GUEST) {
      throw new ForbiddenError('You may not assign this level to this user');
    }
    await this.users.update(userId, { level });
    // Force a fresh login so a ban or demotion takes effect immediately.
    if (level < target.level) await this.sessions.deleteByUser(userId);
  }

  /**
   * Edits another account. As in the legacy system an administrator does not
   * need the account's old password; they may only touch lower-ranked users.
   */
  async updateUser(
    actor: Actor,
    input: {
      userId: number;
      username?: string;
      nickname?: string | null;
      newPassword?: string;
      allowedNetworks?: string[];
    },
  ): Promise<void> {
    requireAdmin(actor);
    const target = await this.users.findById(input.userId);
    if (!target) throw new NotFoundError('User');
    if (target.id !== actor.id && target.level >= actor.level) {
      throw new ForbiddenError('You may not edit this user');
    }
    if (input.username && input.username !== target.username) {
      if (await this.users.usernameTaken(input.username, target.id)) {
        throw new ConflictError('This username is already taken');
      }
    }
    const patch = {
      ...(input.username === undefined ? {} : { username: input.username }),
      ...(input.nickname === undefined ? {} : { nickname: input.nickname }),
      ...(input.newPassword === undefined ? {} : { passwordHash: await hashPassword(input.newPassword) }),
      ...(input.allowedNetworks === undefined ? {} : { allowedNetworks: normalizeNetworks(input.allowedNetworks) }),
    };
    // A new password ends every session of the account.
    if (input.newPassword === undefined) await this.users.update(target.id, patch);
    else await this.users.updateAndEndSessions(target.id, patch);
  }

  async listJudges(actor: Actor) {
    requireAdmin(actor);
    const now = new Date();
    return (await this.judges.list()).map((row) => toJudge(row, now));
  }

  async createJudge(actor: Actor, name: string) {
    requireAdmin(actor);
    if (await this.judges.findByName(name)) throw new ConflictError('A judge with this name already exists');
    const token = `yato_judge_${randomToken()}`;
    const row = await this.judges.create(name, sha256(token));
    return { judge: toJudge(row), token };
  }

  async setJudgeEnabled(actor: Actor, id: number, enabled: boolean): Promise<void> {
    requireAdmin(actor);
    if (!(await this.judges.setEnabled(id, enabled))) throw new NotFoundError('Judge');
  }

  async deleteJudge(actor: Actor, id: number): Promise<void> {
    requireAdmin(actor);
    if (!(await this.judges.delete(id))) throw new NotFoundError('Judge');
  }

  /**
   * Creates every account, or none: a username or e-mail address that is
   * already registered, or that an earlier entry uses, refuses the whole
   * import, and each such entry is named by its index.
   */
  async importUsers(actor: Actor, entries: readonly ImportedUser[]) {
    requireAdmin(actor);
    const errors = await this.importClashes(entries);
    if (errors.length > 0) return { created: 0, errors };

    const rows = await inBatches(
      entries,
      HASHING_AT_ONCE,
      async (entry): Promise<NewUser> => ({
        username: entry.username,
        email: entry.email,
        passwordHash: await hashPassword(entry.password),
        level: UserLevel.USER,
        allowedNetworks: normalizeNetworks(entry.allowedNetworks),
      }),
    );
    try {
      await this.users.createMany(rows);
    } catch (error) {
      // Another request registered one of these since the check: say which, and create nothing.
      if (!isUniqueViolation(error)) throw error;
      const clashes = await this.importClashes(entries);
      if (clashes.length === 0)
        throw new ConflictError(
          'Someone registered one of these usernames or e-mail addresses during the import. Import again to see which',
        );
      return { created: 0, errors: clashes };
    }
    return { created: rows.length, errors };
  }

  /** Entries whose username or e-mail is registered, or used by an earlier entry (case-insensitively). */
  private async importClashes(entries: readonly ImportedUser[]): Promise<{ index: number; message: string }[]> {
    const errors: { index: number; message: string }[] = [];
    const seen = { usernames: new Set<string>(), emails: new Set<string>() };
    const taken = await this.users.clashes(
      entries.map((entry) => entry.username),
      entries.map((entry) => entry.email),
    );
    const takenUsernames = new Set(taken.usernames.map((name) => name.toLowerCase()));
    const takenEmails = new Set(taken.emails.map((email) => email.toLowerCase()));
    entries.forEach((entry, index) => {
      const username = entry.username.toLowerCase();
      const email = entry.email.toLowerCase();
      const message = takenEmails.has(email)
        ? 'This e-mail is already registered'
        : takenUsernames.has(username)
          ? 'This username is already registered'
          : seen.emails.has(email)
            ? 'This e-mail appears earlier in the import'
            : seen.usernames.has(username)
              ? 'This username appears earlier in the import'
              : null;
      if (message) errors.push({ index, message });
      seen.usernames.add(username);
      seen.emails.add(email);
    });
    return errors;
  }

  async siteSettings(actor: Actor): Promise<SiteSettings> {
    requireAdmin(actor);
    return this.settings.get();
  }

  /** Applies IP restriction changes from the next request. */
  async updateSiteSettings(actor: Actor, input: Partial<SiteSettings>): Promise<void> {
    requireAdmin(actor);
    await this.settings.update(input);
    if (input.ipRestriction !== undefined) this.gate.forget();
  }
}
