import { readFile } from 'node:fs/promises';
import { type DrizzleSnapshotJSON, generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { eq, getTableName } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { insertProblem, insertSubmission, insertUser, useTestDatabase } from '../testing/database.js';
import * as schema from './schema.js';

it('has no schema changes missing from the latest migration snapshot', async () => {
  const meta = new URL('../../migrations/meta/', import.meta.url);
  const journal = JSON.parse(await readFile(new URL('_journal.json', meta), 'utf8')) as {
    entries: { tag: string }[];
  };
  const latest = journal.entries.at(-1);
  if (!latest) throw new Error('No migrations found in the journal');
  const [prefix] = latest.tag.split('_');
  const snapshot = JSON.parse(await readFile(new URL(`${prefix}_snapshot.json`, meta), 'utf8')) as DrizzleSnapshotJSON;
  const current = generateDrizzleJson(schema, snapshot.id, undefined, 'snake_case');

  expect(await generateMigration(snapshot, current)).toEqual([]);
});

// Everything schema.ts exports at run time is a table.
const tables = (Object.values(schema) as PgTable[]).map((table) => [getTableName(table), table] as const);

describe('database schema', () => {
  const db = useTestDatabase();

  // The snapshot above is drizzle's record of the migrations, not what their SQL does.
  it.each(tables)('gets every column of %s from the migration SQL', async (_, table) => {
    await expect(db().select().from(table)).resolves.toEqual([]);
  });

  it.each([
    ['an e-mail address that differs only in case', 'second', 'student@example.com', 'users_email_lower_key'],
    ['a username already taken', 'first', 'other@example.com', 'users_username_key'],
  ])('rejects a second account with %s', async (_, username, email, constraint) => {
    await insertUser(db(), { username: 'first', email: 'Student@example.com' });
    await expect(insertUser(db(), { username, email })).rejects.toMatchObject({
      cause: { code: '23505', constraint },
    });
  });

  it('rejects a second judge of the same name', async () => {
    await db()
      .insert(schema.judges)
      .values({ name: 'judge-01', tokenHash: 'a'.repeat(64) });
    await expect(
      db()
        .insert(schema.judges)
        .values({ name: 'judge-01', tokenHash: 'b'.repeat(64) }),
    ).rejects.toMatchObject({ cause: { code: '23505', constraint: 'judges_name_key' } });
  });

  it('uses the application clock for both timestamps on a new problem', async () => {
    const owner = await insertUser(db());
    const now = new Date('2030-01-02T03:04:05.678Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => void vi.useRealTimers());
    vi.setSystemTime(now);
    expect(await insertProblem(db(), owner.id)).toMatchObject({ createdAt: now, updatedAt: now });
  });

  it('allows one testcase ordinal per problem, not per database', async () => {
    const owner = await insertUser(db());
    const first = await insertProblem(db(), owner.id);
    const second = await insertProblem(db(), owner.id);
    const testcase = {
      ordinal: 1,
      name: 'sample',
      inputSha256: 'a'.repeat(64),
      outputSha256: 'b'.repeat(64),
      inputSize: 1,
      outputSize: 1,
    };
    await db()
      .insert(schema.testcases)
      .values([
        { ...testcase, problemId: first.id },
        { ...testcase, problemId: second.id },
      ]);

    await expect(
      db()
        .insert(schema.testcases)
        .values({ ...testcase, problemId: first.id, name: 'another' }),
    ).rejects.toMatchObject({ cause: { code: '23505', constraint: 'testcases_problem_ordinal_key' } });
  });

  it('removes only the attachments belonging to a deleted problem', async () => {
    const owner = await insertUser(db());
    const deleted = await insertProblem(db(), owner.id);
    const retained = await insertProblem(db(), owner.id);
    await db()
      .insert(schema.attachments)
      .values([
        { problemId: deleted.id, name: 'sample.txt', size: 1 },
        { problemId: retained.id, name: 'sample.txt', size: 1 },
      ]);

    await db().delete(schema.problems).where(eq(schema.problems.id, deleted.id));

    expect(await db().select({ problemId: schema.attachments.problemId }).from(schema.attachments)).toEqual([
      { problemId: retained.id },
    ]);
  });

  it('prevents deletion of a problem that has submission history', async () => {
    const owner = await insertUser(db());
    const problem = await insertProblem(db(), owner.id);
    await insertSubmission(db(), { problemId: problem.id, userId: owner.id });

    await expect(db().delete(schema.problems).where(eq(schema.problems.id, problem.id))).rejects.toMatchObject({
      cause: { code: '23503', constraint: 'submissions_problem_id_problems_id_fk' },
    });
  });

  it('rejects a second site settings row even with a different ID', async () => {
    await db().insert(schema.siteSettings).values({});

    await expect(db().insert(schema.siteSettings).values({ id: 2 })).rejects.toMatchObject({
      cause: { code: '23514', constraint: 'site_settings_single_row' },
    });
  });
});
