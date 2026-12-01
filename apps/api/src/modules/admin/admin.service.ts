import { Injectable } from '@nestjs/common';
import { Language, type SiteSettings, UserLevel } from '@yato/contract';
import { type Actor, requireAdmin } from '../../common/actor.js';
import { hashPassword, randomToken, sha256 } from '../../common/crypto.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors.js';
import { type PageInput, pageOf } from '../../common/pagination.js';
import { SessionRepository } from '../auth/session.repository.js';
import { JudgeRepository, type JudgeRow } from '../judge/judge.repository.js';
import { SiteSettingsRepository } from '../site/site.repository.js';
import { UserRepository } from '../user/user.repository.js';

const LANGUAGES = new Set<string>(Object.values(Language));
const isLanguage = (id: string): id is Language => LANGUAGES.has(id);

/** A judge polls about once a second; silence for this long means it is gone. */
export const JUDGE_ONLINE_WITHIN_MS = 30_000;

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

@Injectable()
export class AdminService {
  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly judges: JudgeRepository,
    private readonly site: SiteSettingsRepository,
  ) {}

  /** Site-wide settings, such as the interface language. Administrators only. */
  async updateSiteSettings(actor: Actor, settings: SiteSettings): Promise<void> {
    requireAdmin(actor);
    await this.site.save(settings);
  }

  async listUsers(actor: Actor, input: PageInput & { search?: string }) {
    requireAdmin(actor);
    const { rows, total } = await this.users.list(input, input.search);
    const items = rows.map((user) => ({
      id: user.id,
      username: user.username,
      email: user.email,
      level: user.level as UserLevel,
      nickname: user.nickname,
      createdAt: user.createdAt.toISOString(),
    }));
    return pageOf(items, total, input);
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
    input: { userId: number; username?: string; nickname?: string | null; newPassword?: string },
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
    // An administrator's rename is recorded, but does not count against the user's limit.
    await this.users.update(
      target.id,
      {
        ...(input.username === undefined ? {} : { username: input.username }),
        ...(input.nickname === undefined ? {} : { nickname: input.nickname }),
        ...(input.newPassword === undefined ? {} : { passwordHash: await hashPassword(input.newPassword) }),
      },
      actor.id,
    );
    if (input.newPassword !== undefined) await this.sessions.deleteByUser(target.id);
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
}
