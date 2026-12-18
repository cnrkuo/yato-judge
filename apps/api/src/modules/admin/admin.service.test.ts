import { Logger } from '@nestjs/common';
import { type SiteSettings, UserLevel } from '@yato/contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '../../common/crypto.js';
import { ConflictError, ForbiddenError, NotFoundError, TooManyRequestsError } from '../../common/errors.js';
import { actor, admin, fake, root, user } from '../../testing/fixtures.js';
import { MemoryRateLimitStore } from '../../testing/rate-limits.js';
import { AuthLimits } from '../auth/auth-limits.js';
import type { IpGate } from '../auth/ip-gate.js';
import type { SessionRepository } from '../auth/session.repository.js';
import type { JudgeRepository } from '../judge/judge.repository.js';
import type { UserRepository } from '../user/user.repository.js';
import { AdminService } from './admin.service.js';
import type { SiteSettingsRepository } from './site-settings.repository.js';

const target: { id: number; username: string; email: string; level: number; locale: 'auto'; theme: 'auto' } = {
  id: 50,
  username: 'target',
  email: 'target@example.com',
  level: UserLevel.USER,
  locale: 'auto',
  theme: 'auto',
};

const HOME = '203.0.113.7';

function service(stored = target, repo: Partial<Record<keyof UserRepository, unknown>> = {}) {
  const updates: unknown[][] = [];
  const loggedOut: number[] = [];
  const judgesCreated: unknown[][] = [];
  const created: {
    username: string;
    email: string;
    passwordHash: string;
    level: number;
    allowedNetworks?: string[];
  }[][] = [];
  const site: { ipRestriction: boolean; introductions: { en?: string; 'zh-TW'?: string }; forgotten: number } = {
    ipRestriction: false,
    introductions: {},
    forgotten: 0,
  };
  const limits = new AuthLimits(new MemoryRateLimitStore());
  const admin = new AdminService(
    fake<UserRepository>({
      findById: async (id: number) => (id === stored.id ? stored : undefined),
      update: async (...args: unknown[]) => void updates.push(args),
      updateAndEndSessions: async (id: number, patch: unknown) => {
        updates.push([id, patch]);
        loggedOut.push(id);
      },
      usernameTaken: async () => false,
      clashes: async () => ({ usernames: [], emails: [] }),
      createMany: async (rows: (typeof created)[number]) => void created.push(rows),
      ...repo,
    }),
    fake<SessionRepository>({ deleteByUser: async (id: number) => void loggedOut.push(id) }),
    fake<JudgeRepository>({
      findByName: async (name: string) => (name === 'taken' ? { id: 1 } : undefined),
      create: async (name: string, tokenHash: string) => {
        judgesCreated.push([name, tokenHash]);
        return { id: 2, name, enabled: true, languages: [], lastSeenAt: null, createdAt: new Date(0) };
      },
    }),
    fake<SiteSettingsRepository>({
      get: async () => ({ ipRestriction: site.ipRestriction, introductions: site.introductions }),
      update: async (patch: Partial<SiteSettings>) => Object.assign(site, patch),
    }),
    fake<IpGate>({ forget: () => void site.forgotten++ }),
    limits,
  );
  return { admin, updates, loggedOut, judgesCreated, created, site, limits };
}

describe('AdminService.setUserLevel', () => {
  it('lets an administrator promote and demote lower ranks; demotion logs them out', async () => {
    const promote = service();
    await promote.admin.setUserLevel(admin, target.id, UserLevel.UNVERIFIED);
    expect(promote.updates).toEqual([[target.id, { level: UserLevel.UNVERIFIED }]]);
    expect(promote.loggedOut).toEqual([target.id]);

    const ban = service();
    await ban.admin.setUserLevel(root, target.id, UserLevel.ADMIN);
    expect(ban.loggedOut).toEqual([]);
  });

  it('never reaches up: no peers, no own rank, no self, no guest level', async () => {
    const peer = { ...target, level: UserLevel.ADMIN };
    await expect(service(peer).admin.setUserLevel(admin, peer.id, UserLevel.USER)).rejects.toThrow(ForbiddenError);
    await expect(service().admin.setUserLevel(admin, target.id, UserLevel.ADMIN)).rejects.toThrow(ForbiddenError);
    const self = { ...target, id: admin.id, level: admin.level };
    await expect(service(self).admin.setUserLevel(admin, admin.id, UserLevel.USER)).rejects.toThrow(ForbiddenError);
    await expect(service().admin.setUserLevel(admin, target.id, UserLevel.GUEST)).rejects.toThrow(ForbiddenError);
    await expect(service().admin.setUserLevel(user, target.id, UserLevel.BANNED)).rejects.toThrow(ForbiddenError);
  });
});

describe('AdminService.updateUser', () => {
  it('resets a password without the old one and ends the sessions', async () => {
    const { admin: service_, updates, loggedOut } = service();
    await service_.updateUser(admin, { userId: target.id, newPassword: 'n3w-password' });
    expect(updates[0]?.[1]).toHaveProperty('passwordHash');
    expect(loggedOut).toEqual([target.id]);
  });

  it('refuses a username in use and accounts of the same rank', async () => {
    const taken = service(target, { usernameTaken: async () => true }).admin;
    await expect(taken.updateUser(admin, { userId: target.id, username: 'other' })).rejects.toThrow(ConflictError);
    const peer = { ...target, level: UserLevel.ADMIN };
    await expect(service(peer).admin.updateUser(admin, { userId: peer.id, nickname: 'x' })).rejects.toThrow(
      ForbiddenError,
    );
    const self = { ...target, id: admin.id, level: admin.level };
    await expect(service(self).admin.updateUser(admin, { userId: admin.id, nickname: 'me' })).resolves.toBeUndefined();
  });

  it('renames: only administrators can', async () => {
    const { admin: service_, updates } = service();
    await service_.updateUser(admin, { userId: target.id, username: 'renamed' });
    expect(updates).toEqual([[target.id, { username: 'renamed' }]]);
  });

  it('saves the allowed addresses in their normal form, once each; empty clears them', async () => {
    const { admin: service_, updates } = service();
    await service_.updateUser(admin, {
      userId: target.id,
      allowedNetworks: ['192.168.222.27', '10.1.5.7/24', '192.168.222.27/32'],
    });
    await service_.updateUser(admin, { userId: target.id, allowedNetworks: [] });
    expect(updates.map((update) => update[1])).toEqual([
      { allowedNetworks: ['192.168.222.27/32', '10.1.5.0/24'] },
      { allowedNetworks: [] },
    ]);
  });
});

describe('AdminService.createJudge', () => {
  it('returns the token once and stores only its hash', async () => {
    const { admin: service_, judgesCreated } = service();
    const { token, judge } = await service_.createJudge(admin, 'judge-01');
    expect(token).toMatch(/^yato_judge_[\w-]{43}$/);
    expect(judgesCreated).toEqual([['judge-01', sha256(token)]]);
    expect(judge).toMatchObject({ name: 'judge-01', languages: [] });
  });

  it('refuses a duplicate name and non-administrators', async () => {
    await expect(service().admin.createJudge(admin, 'taken')).rejects.toThrow(ConflictError);
    await expect(service().admin.createJudge(actor(9, UserLevel.USER), 'x')).rejects.toThrow(ForbiddenError);
  });
});

describe('AdminService.importUsers', () => {
  const entry = (name: string, ip = '192.168.222.27') => ({
    username: name,
    email: `${name}@example.com`,
    password: 'secret1',
    allowedNetworks: [ip],
  });

  it('creates every account at once: hashed password, user level, allowed addresses in normal form', async () => {
    const { admin: service_, created } = service();
    await expect(service_.importUsers(admin, [entry('ann'), entry('ben', '192.168.222.28')])).resolves.toEqual({
      created: 2,
      errors: [],
    });
    expect(created).toHaveLength(1);
    expect(created[0]?.map((row) => [row.username, row.email, row.level, row.allowedNetworks])).toEqual([
      ['ann', 'ann@example.com', UserLevel.USER, ['192.168.222.27/32']],
      ['ben', 'ben@example.com', UserLevel.USER, ['192.168.222.28/32']],
    ]);
    expect(created[0]?.[0]?.passwordHash).toMatch(/^scrypt\$/);
  });

  it('creates nothing when a username or e-mail is already registered, saying which entry', async () => {
    const { admin: service_, created } = service(target, {
      clashes: async () => ({ usernames: ['ben'], emails: ['ann@example.com'] }),
    });
    await expect(service_.importUsers(admin, [entry('ann'), entry('ben')])).resolves.toEqual({
      created: 0,
      errors: [
        { index: 0, message: 'This e-mail is already registered' },
        { index: 1, message: 'This username is already registered' },
      ],
    });
    expect(created).toEqual([]);
  });

  it('creates nothing when the import repeats a username or e-mail, naming the later entry', async () => {
    const { admin: service_, created } = service();
    const twice = { ...entry('cat'), email: 'ANN@example.com' };
    const sameName = { ...entry('Ann'), email: 'ann2@example.com' };
    await expect(service_.importUsers(admin, [entry('ann'), twice, sameName])).resolves.toEqual({
      created: 0,
      errors: [
        { index: 1, message: 'This e-mail appears earlier in the import' },
        { index: 2, message: 'This username appears earlier in the import' },
      ],
    });
    expect(created).toEqual([]);
  });

  it('is for administrators only', async () => {
    await expect(service().admin.importUsers(user, [entry('ann')])).rejects.toThrow(ForbiddenError);
  });
});

describe('AdminService.importUsers at the same moment as another', () => {
  it('reports the clash when the database refuses a duplicate that slipped past the check, and creates nothing', async () => {
    let checks = 0;
    const { admin: service_ } = service(target, {
      // Free when first checked; another import registered it before the insert.
      clashes: async () =>
        checks++ === 0 ? { usernames: [], emails: [] } : { usernames: [], emails: ['ANN@example.com'] },
      createMany: async () => {
        throw Object.assign(new Error('Failed query'), {
          cause: Object.assign(new Error('duplicate key'), { code: '23505' }),
        });
      },
    });
    const entries = [
      { username: 'ann', email: 'ann@example.com', password: 'secret1', allowedNetworks: [] },
      { username: 'ben', email: 'ben@example.com', password: 'secret1', allowedNetworks: [] },
    ];
    await expect(service_.importUsers(admin, entries)).resolves.toEqual({
      created: 0,
      errors: [{ index: 0, message: 'This e-mail is already registered' }],
    });
  });
});

describe('AdminService site settings', () => {
  it('reads full settings and turns the IP restriction on, refreshing the gate', async () => {
    const { admin: service_, site } = service();
    await expect(service_.siteSettings(admin)).resolves.toEqual({ ipRestriction: false, introductions: {} });
    await service_.updateSiteSettings(admin, { ipRestriction: true });
    expect(site).toEqual({ ipRestriction: true, introductions: {}, forgotten: 1 });
    await expect(service_.siteSettings(admin)).resolves.toEqual({ ipRestriction: true, introductions: {} });
  });

  it('updates introductions without changing the IP restriction or refreshing its gate', async () => {
    const { admin: service_, site } = service();
    const introductions = { en: 'Welcome', 'zh-TW': '歡迎' };
    await service_.updateSiteSettings(admin, { introductions });
    expect(site).toEqual({ ipRestriction: false, introductions, forgotten: 0 });
    await expect(service_.siteSettings(admin)).resolves.toEqual({ ipRestriction: false, introductions });
  });

  it('is for administrators only', async () => {
    await expect(service().admin.siteSettings(user)).rejects.toThrow(ForbiddenError);
    await expect(service().admin.updateSiteSettings(user, { ipRestriction: true })).rejects.toThrow(ForbiddenError);
  });
});

describe('AdminService.getUser', () => {
  it('gives an administrator the account by username, allowed addresses included', async () => {
    const account = {
      id: 51,
      username: 'li',
      email: 'li@example.com',
      level: UserLevel.USER,
      nickname: null,
      allowedNetworks: ['192.168.222.27/32'],
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const { admin: service_ } = service(target, {
      findByUsername: async (name: string) => (name === 'li' ? account : undefined),
    });
    await expect(service_.getUser(admin, 'li')).resolves.toMatchObject({
      id: 51,
      username: 'li',
      allowedNetworks: ['192.168.222.27/32'],
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await expect(service_.getUser(admin, 'nobody')).rejects.toThrow(NotFoundError);
    await expect(service_.getUser(user, 'li')).rejects.toThrow(ForbiddenError);
  });
});

describe('AdminService rate limits', () => {
  beforeEach(() => {
    // AuthLimits logs a warn line on refusals: kept out of the test output.
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Ten failed logins to `account` from HOME, under its name and its id: the next is refused. */
  async function lockOut(limits: AuthLimits, account: { id: number; username: string }) {
    for (let i = 0; i < 10; i++) {
      await limits.admitLogin(HOME, account.username);
      await limits.admitAccount(HOME, account.id);
    }
  }

  it("clears a lower-ranked account's failed logins", async () => {
    const { admin: admins, limits } = service();
    await lockOut(limits, target);
    await admins.resetUserRateLimits(admin, target.id);
    await expect(limits.admitLogin(HOME, 'target')).resolves.toHaveProperty('windows');
    await expect(limits.admitAccount(HOME, target.id)).resolves.toHaveProperty('windows');
  });

  it('lets an administrator clear their own account', async () => {
    const self = { ...target, id: admin.id, level: admin.level };
    const { admin: admins, limits } = service(self);
    await lockOut(limits, self);
    await admins.resetUserRateLimits(admin, self.id);
    await expect(limits.admitAccount(HOME, self.id)).resolves.toHaveProperty('windows');
  });

  it.each([
    ['a peer administrator', UserLevel.ADMIN],
    ['the site owner', UserLevel.ROOT],
  ])('refuses to clear %s, leaving the counts', async (_, level) => {
    const above = { ...target, level };
    const { admin: admins, limits } = service(above);
    await lockOut(limits, above);
    await expect(admins.resetUserRateLimits(admin, above.id)).rejects.toThrow(
      new ForbiddenError('You may only clear the rate limits of users ranked below you'),
    );
    await expect(limits.admitAccount(HOME, above.id)).rejects.toThrow(TooManyRequestsError);
  });

  it('refuses users below administrator', async () => {
    await expect(service().admin.resetUserRateLimits(user, target.id)).rejects.toThrow(ForbiddenError);
  });

  it('answers a missing account as not found', async () => {
    await expect(service().admin.resetUserRateLimits(admin, 999)).rejects.toThrow(NotFoundError);
  });

  it('lets the site owner clear every count, those by address included', async () => {
    const { admin: admins, limits } = service();
    for (let i = 0; i < 100; i++) await limits.admitRegistration(HOME);
    await admins.resetAllRateLimits(root);
    await expect(limits.admitRegistration(HOME)).resolves.toHaveProperty('windows');
  });

  it('refuses to clear every count for an administrator, leaving them', async () => {
    const { admin: admins, limits } = service();
    for (let i = 0; i < 100; i++) await limits.admitRegistration(HOME);
    await expect(admins.resetAllRateLimits(admin)).rejects.toThrow(
      new ForbiddenError('Only the site owner can clear every rate limit'),
    );
    await expect(limits.admitRegistration(HOME)).rejects.toThrow(TooManyRequestsError);
  });
});
