import { Injectable } from '@nestjs/common';
import { type UserLevel, Verdict } from '@yato/contract';
import { type Actor, requireLogin, toActor } from '../../common/actor.js';
import { hashPassword, md5, sha256, verifyPassword } from '../../common/crypto.js';
import { ForbiddenError, NotFoundError } from '../../common/errors.js';
import { SessionRepository } from '../auth/session.repository.js';
import { SubmissionRepository } from '../submission/submission.repository.js';
import { type UserPatch, UserRepository } from './user.repository.js';

@Injectable()
export class UserService {
  constructor(
    private readonly users: UserRepository,
    private readonly submissions: SubmissionRepository,
    private readonly sessions: SessionRepository,
  ) {}

  async getProfile(viewer: Actor, username: string) {
    const user = await this.users.findByUsername(username);
    if (!user) throw new NotFoundError('User');
    const [totals, best] = await Promise.all([
      this.submissions.totalsOfUser(viewer, user.id),
      this.submissions.bestVerdicts(viewer, user.id),
    ]);
    const byId = (a: number, b: number) => a - b;
    const solved = [...best].filter(([, verdict]) => verdict === Verdict.AC).map(([problemId]) => problemId);
    const tried = [...best].filter(([, verdict]) => verdict !== Verdict.AC).map(([problemId]) => problemId);
    return {
      id: user.id,
      username: user.username,
      level: user.level as UserLevel,
      nickname: user.nickname,
      introduction: user.introduction,
      // Like the legacy site, fall back to the e-mail's Gravatar.
      avatarUrl:
        user.avatarUrl || `https://www.gravatar.com/avatar/${md5(user.email.trim().toLowerCase())}?d=identicon&s=200`,
      createdAt: user.createdAt.toISOString(),
      stats: { ...totals, solvedProblemIds: solved.sort(byId), triedProblemIds: tried.sort(byId) },
    };
  }

  /** Only administrators change usernames (`admin.updateUser`); a username sent here is ignored. */
  async updateProfile(actor: Actor, patch: Pick<UserPatch, 'nickname' | 'introduction' | 'avatarUrl'>) {
    requireLogin(actor);
    const { nickname, introduction, avatarUrl } = patch;
    const fields = Object.fromEntries(
      Object.entries({ nickname, introduction, avatarUrl }).filter(([, value]) => value !== undefined),
    ) as Pick<UserPatch, 'nickname' | 'introduction' | 'avatarUrl'>;
    const user = await this.users.update(actor.id, fields);
    if (!user) throw new NotFoundError('User');
    return toActor(user);
  }

  /**
   * Changes the password and ends every other session, such as a stolen one;
   * the one with `token`, making the change, stays.
   */
  async changePassword(actor: Actor, oldPassword: string, newPassword: string, token: string): Promise<void> {
    requireLogin(actor);
    const user = await this.users.findById(actor.id);
    if (!user) throw new NotFoundError('User');
    if (!(await verifyPassword(oldPassword, user.passwordHash)))
      throw new ForbiddenError('The current password is wrong');
    await this.users.update(actor.id, { passwordHash: await hashPassword(newPassword) });
    await this.sessions.deleteByUser(actor.id, sha256(token));
  }
}
