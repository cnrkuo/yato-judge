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
