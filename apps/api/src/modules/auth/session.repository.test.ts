import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { sessions, users } from '../../database/schema.js';
import { insertUser, useTestDatabase } from '../../testing/database.js';
import { SessionRepository } from './session.repository.js';

const db = useTestDatabase();
const repository = () => new SessionRepository(db());

const hour = 60 * 60 * 1000;
const fromNow = (ms: number) => new Date(Date.now() + ms);

describe('SessionRepository.create', () => {
  it('opens no session once the password that was checked has changed', async () => {
    const checked = await insertUser(db(), { passwordHash: 'old' });
    await db().update(users).set({ passwordHash: 'new' }).where(eq(users.id, checked.id));
    const opened = await repository().create('late', checked, fromNow(hour));
    expect([opened, await repository().findUser('late')]).toEqual([false, undefined]);
  });
});

describe('SessionRepository.findUser', () => {
  it('returns the owner of a live session', async () => {
    const user = await insertUser(db());
    await repository().create('live', user, fromNow(hour));
    expect((await repository().findUser('live'))?.id).toBe(user.id);
  });

  it('ignores an expired session', async () => {
    const user = await insertUser(db());
    await repository().create('old', user, fromNow(-hour));
    expect(await repository().findUser('old')).toBeUndefined();
  });
});

describe('SessionRepository.deleteExpired', () => {
  it('removes only expired sessions', async () => {
    const user = await insertUser(db());
    await repository().create('old', user, fromNow(-hour));
    await repository().create('live', user, fromNow(hour));
    await repository().deleteExpired();
    expect((await db().select({ tokenHash: sessions.tokenHash }).from(sessions)).map((s) => s.tokenHash)).toEqual([
      'live',
    ]);
  });
});

describe('SessionRepository.deleteByUser', () => {
  it("ends every session of the user and no one else's", async () => {
    const [alice, bob] = [await insertUser(db()), await insertUser(db())];
    await repository().create('a1', alice, fromNow(hour));
    await repository().create('a2', alice, fromNow(hour));
    await repository().create('b1', bob, fromNow(hour));
    await repository().deleteByUser(alice.id);
    expect((await db().select({ tokenHash: sessions.tokenHash }).from(sessions)).map((s) => s.tokenHash)).toEqual([
      'b1',
    ]);
  });
});
