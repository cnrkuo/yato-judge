import { Verdict } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { hashPassword, sha256 } from '../../common/crypto.js';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../common/errors.js';
import { fake, guest, user } from '../../testing/fixtures.js';
import type { SessionRepository } from '../auth/session.repository.js';
import type { SubmissionRepository } from '../submission/submission.repository.js';
import type { UserPatch, UserRepository } from './user.repository.js';
import { UserService } from './user.service.js';

const stored = {
  id: user.id,
  username: user.username,
  email: ' User1@Example.com ',
  level: user.level,
  nickname: null,
  introduction: '> Stay hungry.\n>\n> — Steve Jobs',
  avatarUrl: null,
  passwordHash: '',
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

function service(users: Partial<Record<keyof UserRepository, unknown>> = {}) {
  const patches: UserPatch[] = [];
  const endedSessions: unknown[][] = [];
  const users_ = fake<UserRepository>({
    findById: async () => stored,
    findByUsername: async (username: string) =>
      username.toLowerCase() === stored.username.toLowerCase() ? stored : undefined,
    update: async (_id: number, patch: UserPatch) => {
      patches.push(patch);
      return { ...stored, ...patch };
    },
    usernameTaken: async () => false,
    ...users,
  });
  const submissions = fake<SubmissionRepository>({
    totalsOfUser: async () => ({ submissions: 3, accepted: 1 }),
    bestVerdicts: async () =>
      new Map([
        [7, Verdict.AC],
        [2, Verdict.WA],
        [3, Verdict.AC],
      ]),
  });
  const sessions = fake<SessionRepository>({
    deleteByUser: async (...args: unknown[]) => void endedSessions.push(args),
  });
  return { service: new UserService(users_, submissions, sessions), patches, endedSessions };
}

describe('UserService.getProfile', () => {
  it('shows the self-introduction as written and the solved and tried problems in order', async () => {
    const profile = await service().service.getProfile(guest, stored.username.toUpperCase());
    expect(profile.introduction).toBe(stored.introduction);
    expect(profile.stats).toEqual({ submissions: 3, accepted: 1, solvedProblemIds: [3, 7], triedProblemIds: [2] });
  });

  it('is found by username, not by id', async () => {
    await expect(service().service.getProfile(guest, String(stored.id))).rejects.toThrow(NotFoundError);
  });

  it("falls back to the e-mail's Gravatar without an avatar", async () => {
    const { avatarUrl } = await service().service.getProfile(guest, stored.username);
    // md5 of the trimmed, lower-cased address
    expect(avatarUrl).toMatch(/^https:\/\/www\.gravatar\.com\/avatar\/[0-9a-f]{32}\?d=identicon&s=200$/);
  });
});

describe('UserService.updateProfile', () => {
  it('saves the self-introduction', async () => {
    const { service: users, patches } = service();
    await users.updateProfile(user, { introduction: 'I like graphs.' });
    expect(patches).toEqual([{ introduction: 'I like graphs.' }]);
  });

  it('never renames: a username sent anyway is ignored, and guests are refused', async () => {
    const { service: users, patches } = service();
    await users.updateProfile(user, { username: 'someone', nickname: 'Al' } as never);
    expect(patches).toEqual([{ nickname: 'Al' }]);
    await expect(service().service.updateProfile(guest, { introduction: 'x' })).rejects.toThrow(UnauthorizedError);
  });
});

describe('UserService.changePassword', () => {
  const withPassword = async () => {
    const account = { ...stored, passwordHash: await hashPassword('old-secret') };
    return service({ findById: async () => account });
  };

  it('needs the old password, and ends no session without it', async () => {
    const { service: users, patches, endedSessions } = await withPassword();
    await expect(users.changePassword(user, 'wrong', 'new-secret', 'token')).rejects.toThrow(ForbiddenError);
    expect([patches, endedSessions]).toEqual([[], []]);
  });

  it('ends every session but the one changing the password', async () => {
    const { service: users, endedSessions } = await withPassword();
    await users.changePassword(user, 'old-secret', 'new-secret', 'token');
    expect(endedSessions).toEqual([[user.id, sha256('token')]]);
  });
});
