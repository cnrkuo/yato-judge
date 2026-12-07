import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { AccessLevel, RegisterType, UserLevel } from '@yato/contract';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import type { Database } from '../database/database.module.js';
import * as schema from '../database/schema.js';

/**
 * A real PostgreSQL (PGlite, in process) with the application's migrations,
 * for the integration tests of the repositories. Call once per test file, at
 * the top: the database starts once for the file and every table is emptied
 * before each test, so tests never see each other's rows.
 *
 * `db()` is only valid inside a test or hook.
 */
export function useTestDatabase(): () => Database {
  let client: PGlite | undefined;
  let db: Database | undefined;

  beforeAll(async () => {
    client = new PGlite();
    const pglite = drizzle(client, { schema, casing: 'snake_case' });
    await migrate(pglite, { migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)) });
    // Both drivers build the same SQL; `execute` returns `{ rows }` in both.
    db = pglite as unknown as Database;
  }, 60_000);

  beforeEach(async () => {
    if (!client) throw new Error('useTestDatabase: the database did not start; see the error of beforeAll');
    const { rows } = await client.query<{ name: string }>(
      `select quote_ident(tablename) as name from pg_tables where schemaname = 'public'`,
    );
    await client.exec(`truncate ${rows.map((row) => row.name).join(', ')} restart identity cascade`);
  });

  afterAll(async () => {
    await client?.close();
  });

  return () => {
    if (!db) throw new Error('useTestDatabase: the database is only available inside tests');
    return db;
  };
}

// Rows with every required column filled in; a test overrides only what it is about.

function inserted<T>([row]: T[]): T {
  if (!row) throw new Error('insert returned no row');
  return row;
}

/** Gives each inserted user a username of its own, unless the test picks one. */
let userCount = 0;

export async function insertUser(db: Database, row: Partial<typeof schema.users.$inferInsert> = {}) {
  const username = row.username ?? `member${++userCount}`;
  return inserted(
    await db
      .insert(schema.users)
      .values({ email: `${username}@example.com`, username, passwordHash: 'x', level: UserLevel.USER, ...row })
      .returning(),
  );
}

export async function insertProblem(
  db: Database,
  ownerId: number,
  row: Partial<typeof schema.problems.$inferInsert> = {},
) {
  return inserted(
    await db
      .insert(schema.problems)
      .values({
        ownerId,
        title: 'A problem',
        contentAccess: AccessLevel.OPEN,
        codeviewAccess: AccessLevel.HIDDEN,
        ...row,
      })
      .returning(),
  );
}

export async function insertSubmission(
  db: Database,
  row: Pick<typeof schema.submissions.$inferInsert, 'problemId' | 'userId'> &
    Partial<typeof schema.submissions.$inferInsert>,
) {
  return inserted(
    await db
      .insert(schema.submissions)
      .values({ language: 'cpp', code: '', ...row })
      .returning(),
  );
}

export async function insertContest(
  db: Database,
  ownerId: number,
  row: Partial<typeof schema.contests.$inferInsert> = {},
) {
  return inserted(
    await db
      .insert(schema.contests)
      .values({
        ownerId,
        title: 'A contest',
        style: 'icpc',
        startAt: new Date('2026-01-01T09:00:00Z'),
        endAt: new Date('2026-01-01T12:00:00Z'),
        registerType: RegisterType.OPEN,
        ...row,
      })
      .returning(),
  );
}
