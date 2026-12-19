import { UserLevel } from '@yato/contract';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { sessions } from '../../database/schema.js';
import { insertUser, useTestDatabase } from '../../testing/database.js';
import { type NewUser, UserRepository } from './user.repository.js';

const db = useTestDatabase();
const repository = () => new UserRepository(db());

const newUser = (username: string, email = `${username}@example.com`): NewUser => ({
  username,
  email,
  passwordHash: 'x',
  level: UserLevel.USER,
});

describe('UserRepository.findByUsername', () => {
  it('ignores case', async () => {
    const alice = await insertUser(db(), { username: 'Alice' });
    expect((await repository().findByUsername('aLICE'))?.id).toBe(alice.id);
  });
});

describe('UserRepository.findByUsernames', () => {
  it('finds accounts whatever case, ignoring unknown names', async () => {
    const alice = await insertUser(db(), { username: 'alice' });
    const bob = await insertUser(db(), { username: 'bob' });
    const found = await repository().findByUsernames(['ALICE', 'Bob', 'ghost']);
    expect(found.map((user) => user.id).sort((a, b) => a - b)).toEqual([alice.id, bob.id].sort((a, b) => a - b));
  });

  it('returns nothing for no names', async () => {
    expect(await repository().findByUsernames([])).toEqual([]);
  });
});

describe('UserRepository.findByIdentifier', () => {
  it.each(['ALICE@Example.com', 'alice'])('finds the account by %s', async (identifier) => {
    const alice = await insertUser(db(), { username: 'Alice', email: 'alice@example.com' });
    expect((await repository().findByIdentifier(identifier))?.id).toBe(alice.id);
  });
});

describe('UserRepository.registrationClash', () => {
  it('names the e-mail address when it is taken, whatever its case', async () => {
    await insertUser(db(), { username: 'alice', email: 'alice@example.com' });
    expect(await repository().registrationClash('Alice@Example.com', 'someone')).toBe('email');
  });

  it('names the username when only it is taken', async () => {
    await insertUser(db(), { username: 'alice', email: 'alice@example.com' });
    expect(await repository().registrationClash('new@example.com', 'ALICE')).toBe('username');
  });

  it('finds no clash for new identifiers', async () => {
    await insertUser(db(), { username: 'alice' });
    expect(await repository().registrationClash('bob@example.com', 'bob')).toBeNull();
  });
});

describe('UserRepository.usernameTaken', () => {
  it("does not count the user's own account", async () => {
    const alice = await insertUser(db(), { username: 'alice' });
    expect(await repository().usernameTaken('Alice', alice.id)).toBe(false);
  });

  it('counts another account using the name in another case', async () => {
    await insertUser(db(), { username: 'alice' });
    const bob = await insertUser(db(), { username: 'bob' });
    expect(await repository().usernameTaken('Alice', bob.id)).toBe(true);
  });
});

describe('UserRepository.createMany', () => {
  it('creates none of the accounts when one cannot be created', async () => {
    await insertUser(db(), { username: 'taken' });
    await expect(repository().createMany([newUser('fresh'), newUser('taken', 'other@example.com')])).rejects.toThrow();
    expect(await repository().findByUsername('fresh')).toBeUndefined();
  });
});

describe('UserRepository.updateAndEndSessions', () => {
  /** An account signed in twice, as `here` and `elsewhere`. */
  async function signedInTwice() {
    const user = await insertUser(db(), { passwordHash: 'old' });
    const expiresAt = new Date(Date.now() + 60_000);
    await db()
      .insert(sessions)
      .values(['here', 'elsewhere'].map((tokenHash) => ({ tokenHash, userId: user.id, expiresAt })));
    return user;
  }
  const liveSessions = async () => (await db().select().from(sessions)).map((session) => session.tokenHash).sort();

  it('saves the change and ends the sessions, but the one to keep', async () => {
    const user = await signedInTwice();
    await repository().updateAndEndSessions(user.id, { passwordHash: 'new' }, { keepTokenHash: 'here' });
    expect([(await repository().findById(user.id))?.passwordHash, await liveSessions()]).toEqual(['new', ['here']]);
  });

  it('ends every session when none is to be kept', async () => {
    const user = await signedInTwice();
    await repository().updateAndEndSessions(user.id, { passwordHash: 'new' });
    expect(await liveSessions()).toEqual([]);
  });

  it('changes nothing when the password is no longer the one that was checked', async () => {
    const user = await signedInTwice();
    const saved = await repository().updateAndEndSessions(
      user.id,
      { passwordHash: 'new' },
      { ifPasswordHash: 'older' },
    );
    expect([saved, (await repository().findById(user.id))?.passwordHash, await liveSessions()]).toEqual([
      false,
      'old',
      ['elsewhere', 'here'],
    ]);
  });

  it('changes nothing when the sessions cannot be ended', async () => {
    const user = await signedInTwice();
    await db().execute(sql`create function refuse() returns trigger language plpgsql
      as $$ begin raise exception 'sessions are stuck'; end $$`);
    await db().execute(sql`create trigger refuse before delete on sessions execute function refuse()`);
    try {
      await expect(repository().updateAndEndSessions(user.id, { passwordHash: 'new' })).rejects.toThrow();
      expect((await repository().findById(user.id))?.passwordHash).toBe('old');
    } finally {
      await db().execute(sql`drop function refuse() cascade`);
    }
  });
});

describe('UserRepository.register', () => {
  const account = (username: string) => ({ username, email: `${username}@example.com`, passwordHash: 'x' });

  it('makes the very first account the site owner, later ones users', async () => {
    const first = await repository().register(account('first'));
    const second = await repository().register(account('second'));
    expect([first.level, second.level]).toEqual([UserLevel.ROOT, UserLevel.USER]);
  });

  it('makes only one owner of accounts registered at the same moment', async () => {
    const both = await Promise.all([repository().register(account('ann')), repository().register(account('ben'))]);
    expect(both.map((user) => user.level).sort((a, b) => a - b)).toEqual([UserLevel.USER, UserLevel.ROOT]);
  });
});

describe('UserRepository.clashes', () => {
  it('returns the usernames and e-mail addresses already in use, as they were asked for', async () => {
    await insertUser(db(), { username: 'alice', email: 'alice@example.com' });
    expect(await repository().clashes(['ALICE', 'bob'], ['Alice@example.com', 'bob@example.com'])).toEqual({
      usernames: ['ALICE'],
      emails: ['Alice@example.com'],
    });
  });
});

describe('UserRepository.list', () => {
  it('searches usernames and e-mail addresses, without regard to case', async () => {
    const alice = await insertUser(db(), { username: 'alice', email: 'a@school.example' });
    const bob = await insertUser(db(), { username: 'bob', email: 'bob@SCHOOL.example' });
    await insertUser(db(), { username: 'carol', email: 'carol@home.example' });
    const { rows, total } = await repository().list({ page: 1, pageSize: 50 }, 'school');
    expect({ ids: rows.map((row) => row.id), total }).toEqual({ ids: [alice.id, bob.id], total: 2 });
  });

  it('matches wildcard characters in the search literally', async () => {
    const underscored = await insertUser(db(), { username: 'a_b' });
    await insertUser(db(), { username: 'axb' });
    await insertUser(db(), { username: 'a%b' });
    const { rows, total } = await repository().list({ page: 1, pageSize: 50 }, 'a_b');
    expect({ ids: rows.map((row) => row.id), total }).toEqual({ ids: [underscored.id], total: 1 });
  });
});
