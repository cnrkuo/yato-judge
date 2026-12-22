import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { sessions, users } from '../../database/schema.js';
import { insertUser, useTestDatabase } from '../../testing/database.js';
import { SessionRepository } from './session.repository.js';

const db = useTestDatabase();
const repository = () => new SessionRepository(db());

const hour = 60 * 60 * 1000;
const fromNow = (ms: number) => new Date(Date.now() + ms);
const lab = { address: '192.168.222.14', browser: 'Firefox', system: 'Windows' };

describe('SessionRepository.create', () => {
  it('opens no session once the password that was checked has changed', async () => {
    const checked = await insertUser(db(), { passwordHash: 'old' });
    await db().update(users).set({ passwordHash: 'new' }).where(eq(users.id, checked.id));
    const opened = await repository().create('late', checked, fromNow(hour), lab);
    expect([opened, await repository().find('late')]).toEqual([false, undefined]);
  });

  it('records what the session is opened from', async () => {
    const user = await insertUser(db());
    await repository().create('live', user, fromNow(hour), lab);
    expect((await db().select().from(sessions))[0]).toMatchObject(lab);
  });
});

describe('SessionRepository.find', () => {
  it('returns the owner of a live session', async () => {
    const user = await insertUser(db());
    await repository().create('live', user, fromNow(hour), lab);
    expect((await repository().find('live'))?.user.id).toBe(user.id);
  });

  it('says a session just opened was active just now', async () => {
    const user = await insertUser(db());
    const before = Date.now();
    await repository().create('live', user, fromNow(hour), lab);
    const lastActiveAt = (await repository().find('live'))?.lastActiveAt?.getTime();
    expect(lastActiveAt).toBeGreaterThanOrEqual(before);
  });

  it('ignores an expired session', async () => {
    const user = await insertUser(db());
    await repository().create('old', user, fromNow(-hour), lab);
    expect(await repository().find('old')).toBeUndefined();
  });
});

describe('SessionRepository.recordUse', () => {
  const phone = { address: '203.0.113.7', browser: 'Chrome', system: 'Android' };
  const stored = async () => (await db().select().from(sessions))[0];

  it('fills in a session opened before details were recorded', async () => {
    const user = await insertUser(db());
    await db()
      .insert(sessions)
      .values({ tokenHash: 'old', userId: user.id, expiresAt: fromNow(hour) });
    await repository().recordUse('old', phone, fromNow(-hour));
    expect(await stored()).toMatchObject({ ...phone, lastActiveAt: expect.any(Date) });
  });

  it('replaces a record older than the cutoff', async () => {
    const user = await insertUser(db());
    await repository().create('live', user, fromNow(hour), lab);
    await repository().recordUse('live', phone, fromNow(hour));
    expect(await stored()).toMatchObject(phone);
  });

  it('replaces a record made exactly at the cutoff', async () => {
    const user = await insertUser(db());
    const cutoff = fromNow(-hour);
    await db()
      .insert(sessions)
      .values({ tokenHash: 'live', userId: user.id, expiresAt: fromNow(hour), ...lab, lastActiveAt: cutoff });
    await repository().recordUse('live', phone, cutoff);
    expect(await stored()).toMatchObject(phone);
  });

  it('leaves a record newer than the cutoff alone, so simultaneous requests write once', async () => {
    const user = await insertUser(db());
    await repository().create('live', user, fromNow(hour), lab);
    await repository().recordUse('live', phone, fromNow(-hour));
    expect(await stored()).toMatchObject(lab);
  });

  it('leaves the other sessions of the user alone', async () => {
    const user = await insertUser(db());
    await repository().create('other', user, fromNow(hour), lab);
    await repository().recordUse('live', phone, fromNow(hour));
    expect(await stored()).toMatchObject(lab);
  });
});

describe('SessionRepository.deleteExpired', () => {
  it('removes only expired sessions', async () => {
    const user = await insertUser(db());
    await repository().create('old', user, fromNow(-hour), lab);
    await repository().create('live', user, fromNow(hour), lab);
    await repository().deleteExpired();
    expect((await db().select({ tokenHash: sessions.tokenHash }).from(sessions)).map((s) => s.tokenHash)).toEqual([
      'live',
    ]);
  });
});

describe('SessionRepository.deleteByUser', () => {
  it("ends every session of the user and no one else's", async () => {
    const [alice, bob] = [await insertUser(db()), await insertUser(db())];
    await repository().create('a1', alice, fromNow(hour), lab);
    await repository().create('a2', alice, fromNow(hour), lab);
    await repository().create('b1', bob, fromNow(hour), lab);
    await repository().deleteByUser(alice.id);
    expect((await db().select({ tokenHash: sessions.tokenHash }).from(sessions)).map((s) => s.tokenHash)).toEqual([
      'b1',
    ]);
  });
});

describe('SessionRepository.listByUser', () => {
  const minute = 60 * 1000;
  const insertSession = (tokenHash: string, userId: number, row: Partial<typeof sessions.$inferInsert> = {}) =>
    db()
      .insert(sessions)
      .values({ tokenHash, userId, expiresAt: fromNow(hour), ...row });
  const listed = async (userId: number) => (await repository().listByUser(userId)).map((s) => s.tokenHash);

  it('puts the most recently active session first and those never recorded last', async () => {
    const alice = await insertUser(db());
    await insertSession('never', alice.id);
    await insertSession('hour ago', alice.id, { lastActiveAt: fromNow(-hour) });
    await insertSession('minute ago', alice.id, { lastActiveAt: fromNow(-minute) });
    expect(await listed(alice.id)).toEqual(['minute ago', 'hour ago', 'never']);
  });

  it('puts the newest sign-in first among sessions never recorded', async () => {
    const alice = await insertUser(db());
    await insertSession('older', alice.id, { createdAt: fromNow(-2 * hour) });
    await insertSession('newest', alice.id, { createdAt: fromNow(-minute) });
    await insertSession('newer', alice.id, { createdAt: fromNow(-hour) });
    expect(await listed(alice.id)).toEqual(['newest', 'newer', 'older']);
  });

  it('leaves out an expired session', async () => {
    const alice = await insertUser(db());
    await insertSession('live', alice.id);
    await insertSession('expired', alice.id, { expiresAt: fromNow(-hour) });
    expect(await listed(alice.id)).toEqual(['live']);
  });

  it("leaves out everyone else's sessions", async () => {
    const [alice, bob] = [await insertUser(db()), await insertUser(db())];
    await insertSession('a1', alice.id);
    await insertSession('b1', bob.id);
    expect(await listed(alice.id)).toEqual(['a1']);
  });
});

describe('SessionRepository.deleteOwn', () => {
  /** Alice signed in twice and Bob once; `idOf` gives a session's id by its token hash. */
  const signedIn = async () => {
    const [alice, bob] = [await insertUser(db()), await insertUser(db())];
    await repository().create('a1', alice, fromNow(hour), lab);
    await repository().create('a2', alice, fromNow(hour), lab);
    await repository().create('b1', bob, fromNow(hour), lab);
    const ids = new Map((await db().select().from(sessions)).map((s) => [s.tokenHash, s.id]));
    return { alice, idOf: (tokenHash: string) => ids.get(tokenHash) ?? '' };
  };
  const remaining = async () => (await db().select().from(sessions)).map((s) => s.tokenHash).sort();

  it('ends the session named and no other', async () => {
    const { alice, idOf } = await signedIn();
    await repository().deleteOwn(alice.id, idOf('a1'));
    expect(await remaining()).toEqual(['a2', 'b1']);
  });

  it("leaves someone else's session alone, without an error", async () => {
    const { alice, idOf } = await signedIn();
    await repository().deleteOwn(alice.id, idOf('b1'));
    expect(await remaining()).toEqual(['a1', 'a2', 'b1']);
  });

  it('deletes nothing for an unknown id, without an error', async () => {
    const { alice } = await signedIn();
    await repository().deleteOwn(alice.id, '00000000-0000-4000-8000-000000000000');
    expect(await remaining()).toEqual(['a1', 'a2', 'b1']);
  });
});
