import { Logger } from '@nestjs/common';
import { Verdict } from '@yato/contract';
import { describe, expect, it, vi } from 'vitest';
import { hashPassword, sha256 } from '../../common/crypto.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../../common/errors.js';
import { fake, guest, user } from '../../testing/fixtures.js';
import { MemoryRateLimitStore } from '../../testing/rate-limits.js';
import { AuthLimits } from '../auth/auth-limits.js';
import type { ProblemRepository } from '../problem/problem.repository.js';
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
  locale: 'auto' as const,
  theme: 'auto' as const,
  passwordHash: '',
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

const someVerdicts = () =>
  new Map([
    [7, Verdict.AC],
    [2, Verdict.WA],
    [3, Verdict.AC],
  ]);

function service(
  users: Partial<Record<keyof UserRepository, unknown>> = {},
  { lastVisible = 10, best = someVerdicts() } = {},
) {
  const patches: UserPatch[] = [];
  const passwordChanges: unknown[][] = [];
  const users_ = fake<UserRepository>({
    findById: async () => stored,
    findByUsername: async (username: string) =>
      username.toLowerCase() === stored.username.toLowerCase() ? stored : undefined,
    update: async (_id: number, patch: UserPatch) => {
      patches.push(patch);
      return { ...stored, ...patch };
    },
    usernameTaken: async () => false,
    updateAndEndSessions: async (...args: unknown[]) => passwordChanges.push(args) > 0,
    ...users,
  });
  const submissions = fake<SubmissionRepository>({
    totalsOfUser: async () => ({ submissions: 3, accepted: 1 }),
    bestVerdicts: async () => best,
  });
  const visibilityChecks: unknown[] = [];
  const problems = fake<ProblemRepository>({
    lastVisibleId: async (viewer: unknown) => {
      visibilityChecks.push(viewer);
      return lastVisible;
    },
  });
  const limits = new AuthLimits(new MemoryRateLimitStore());
  return {
    service: new UserService(users_, submissions, problems, limits),
    patches,
    passwordChanges,
    visibilityChecks,
  };
}

describe('UserService.getProfile', () => {
  it('shows the self-introduction as written and the solved and tried problems in order', async () => {
    const profile = await service().service.getProfile(guest, stored.username.toUpperCase());
    expect(profile.introduction).toBe(stored.introduction);
    expect(profile.stats).toEqual({
      submissions: 3,
      accepted: 1,
      solvedProblemIds: [3, 7],
      triedProblemIds: [2],
      lastProblemId: 10,
    });
  });

  it('runs the grid to a touched problem above the visible ones', async () => {
    const profile = await service({}, { lastVisible: 5 }).service.getProfile(guest, stored.username);
    expect(profile.stats.lastProblemId).toBe(7);
  });

  it('finds the last problem among more touched problems than a call takes arguments', async () => {
    const best = new Map(Array.from({ length: 500_000 }, (_, i) => [i + 1, Verdict.WA]));
    const profile = await service({}, { best }).service.getProfile(guest, stored.username);
    expect(profile.stats.lastProblemId).toBe(500_000);
  });

  it('checks visibility as the viewer, not as the profile owner', async () => {
    const { service: users, visibilityChecks } = service();
    await users.getProfile(guest, stored.username);
    expect(visibilityChecks).toEqual([guest]);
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

  it('saves the language the user chose and returns it', async () => {
    const { service: users, patches } = service();
    const updated = await users.updateProfile(user, { locale: 'zh-TW' });
    expect(patches).toEqual([{ locale: 'zh-TW' }]);
    expect(updated.locale).toBe('zh-TW');
  });

  it('leaves the language alone when only the nickname changes', async () => {
    const { service: users } = service({
      update: async (_id: number, patch: UserPatch) => ({ ...stored, locale: 'zh-TW' as const, ...patch }),
    });
    const updated = await users.updateProfile(user, { nickname: 'Al' });
    expect(updated.locale).toBe('zh-TW');
  });

  it('saves the theme the user chose and returns it', async () => {
    const { service: users, patches } = service();
    const updated = await users.updateProfile(user, { theme: 'light' });
    expect(patches).toEqual([{ theme: 'light' }]);
    expect(updated.theme).toBe('light');
  });

  it('leaves the theme alone when only the nickname changes', async () => {
    const { service: users } = service({
      update: async (_id: number, patch: UserPatch) => ({ ...stored, theme: 'dark' as const, ...patch }),
    });
    const updated = await users.updateProfile(user, { nickname: 'Al' });
    expect(updated.theme).toBe('dark');
  });

  it('reports an account that disappeared before the change was saved', async () => {
    const { service: users } = service({ update: async () => undefined });
    await expect(users.updateProfile(user, { nickname: 'Al' })).rejects.toThrow(NotFoundError);
  });

  it('never renames: a username sent anyway is ignored, and guests are refused', async () => {
    const { service: users, patches } = service();
    await users.updateProfile(user, { username: 'someone', nickname: 'Al' } as never);
    expect(patches).toEqual([{ nickname: 'Al' }]);
    await expect(service().service.updateProfile(guest, { introduction: 'x' })).rejects.toThrow(UnauthorizedError);
  });
});

describe('UserService.changePassword', () => {
  const withPassword = async (users: Partial<Record<keyof UserRepository, unknown>> = {}) => {
    const account = { ...stored, passwordHash: await hashPassword('old-secret') };
    return { ...service({ findById: async () => account, ...users }), account };
  };
  const here = { token: 'token', address: '203.0.113.7' };
  const right = { oldPassword: 'old-secret', newPassword: 'new-secret' };
  const wrong = { oldPassword: 'wrong', newPassword: 'new-secret' };

  it('needs the old password, and ends no session without it', async () => {
    const { service: users, passwordChanges } = await withPassword();
    await expect(users.changePassword(user, wrong, here)).rejects.toThrow(ForbiddenError);
    expect(passwordChanges).toEqual([]);
  });

  it('reports an account that disappeared before the change', async () => {
    const { service: users } = await withPassword({ findById: async () => undefined });
    await expect(users.changePassword(user, right, here)).rejects.toThrow(NotFoundError);
  });

  it('ends every session but the one changing the password', async () => {
    const { service: users, passwordChanges, account } = await withPassword();
    await users.changePassword(user, right, here);
    const guard = { keepTokenHash: sha256('token'), ifPasswordHash: account.passwordHash };
    expect(passwordChanges).toEqual([[user.id, { passwordHash: expect.any(String) }, guard]]);
  });

  it('says so when another change got there first', async () => {
    const { service: users } = await withPassword({ updateAndEndSessions: async () => false });
    await expect(users.changePassword(user, right, here)).rejects.toThrow(ConflictError);
  });

  it('stops listening after too many wrong passwords, even to the right one', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service: users, passwordChanges } = await withPassword();
    for (let i = 0; i < 10; i++) await expect(users.changePassword(user, wrong, here)).rejects.toThrow(ForbiddenError);
    await expect(users.changePassword(user, right, here)).rejects.toThrow(TooManyRequestsError);
    expect(passwordChanges).toEqual([]);
  });
});
