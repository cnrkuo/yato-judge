import { Injectable } from '@nestjs/common';
import { type UserLevel, Verdict } from '@yato/contract';
import { type Actor, requireLogin, toActor } from '../../common/actor.js';
import { hashPassword, md5, sha256, verifyPassword } from '../../common/crypto.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors.js';
import { AuthLimits } from '../auth/auth-limits.js';
import { ProblemRepository } from '../problem/problem.repository.js';
import { SubmissionRepository } from '../submission/submission.repository.js';
import { type UserPatch, UserRepository } from './user.repository.js';

@Injectable()
export class UserService {
  constructor(
    private readonly users: UserRepository,
    private readonly submissions: SubmissionRepository,
    private readonly problems: ProblemRepository,
    private readonly limits: AuthLimits,
  ) {}

  async getProfile(viewer: Actor, username: string) {
    const user = await this.users.findByUsername(username);
    if (!user) throw new NotFoundError('User');
    const [totals, best, lastVisible] = await Promise.all([
      this.submissions.totalsOfUser(viewer, user.id),
      this.submissions.bestVerdicts(viewer, user.id),
      this.problems.lastVisibleId(viewer),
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
      stats: {
        ...totals,
        solvedProblemIds: solved.sort(byId),
        triedProblemIds: tried.sort(byId),
        // A problem hidden after the user submitted to it still counts.
        // Not `Math.max(...keys)`: a long history would pass too many arguments.
        lastProblemId: [...best.keys()].reduce((last, id) => Math.max(last, id), lastVisible),
      },
    };
  }

  /** Only administrators change usernames (`admin.updateUser`); a username sent here is ignored. */
  async updateProfile(
    actor: Actor,
    patch: Pick<UserPatch, 'nickname' | 'introduction' | 'avatarUrl' | 'locale' | 'theme'>,
  ) {
    requireLogin(actor);
    const { nickname, introduction, avatarUrl, locale, theme } = patch;
    const fields = Object.fromEntries(
      Object.entries({ nickname, introduction, avatarUrl, locale, theme }).filter(([, value]) => value !== undefined),
    ) as Pick<UserPatch, 'nickname' | 'introduction' | 'avatarUrl' | 'locale' | 'theme'>;
    const user = await this.users.update(actor.id, fields);
    if (!user) throw new NotFoundError('User');
    return toActor(user);
  }

  /**
   * Changes the password and ends every other session, such as a stolen one;
   * the one with `from.token`, making the change, stays. Wrong guesses at the
   * old password are limited by account and by `from.address`.
   */
  async changePassword(
    actor: Actor,
    { oldPassword, newPassword }: { oldPassword: string; newPassword: string },
    from: { token: string; address: string },
  ): Promise<void> {
    requireLogin(actor);
    const user = await this.users.findById(actor.id);
    if (!user) throw new NotFoundError('User');
    const admitted = await this.limits.admitPasswordChange(from.address, actor.id);
    if (!(await verifyPassword(oldPassword, user.passwordHash)))
      throw new ForbiddenError('The current password is wrong', { key: 'settings_wrong_password', params: {} });
    await this.limits.passwordChangeSucceeded(from.address, actor.id, admitted);
    const passwordHash = await hashPassword(newPassword);
    const saved = await this.users.updateAndEndSessions(
      actor.id,
      { passwordHash },
      { keepTokenHash: sha256(from.token), ifPasswordHash: user.passwordHash },
    );
    if (!saved) throw new ConflictError('Your password was just changed elsewhere; this change was not saved');
  }
}
