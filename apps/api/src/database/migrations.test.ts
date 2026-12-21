import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const migrations = fileURLToPath(new URL('../../migrations', import.meta.url));

/** Applies every migration before the named one, then that one; the schema is the same one the app migrates to. */
async function migrateThrough(client: PGlite, name: string): Promise<string> {
  const files = (await readdir(migrations)).filter((file) => file.endsWith('.sql')).sort();
  const target = files.find((file) => file.endsWith(`_${name}.sql`));
  if (!target) throw new Error(`no migration named ${name}`);
  for (const file of files.slice(0, files.indexOf(target))) {
    await client.exec(await readFile(join(migrations, file), 'utf8'));
  }
  return target;
}

const fixture = `
  insert into users (email, username, password_hash, level) values ('owner@example.com', 'owner', 'x', 8);
  insert into problems (owner_id, title, content_access, codeview_access, score_groups) values
    (1, 'Two groups', -1, 8, '[[30, 2], [70, 2]]'::jsonb),
    (1, 'Empty group', -1, 8, '[[10, 0], [90, 2]]'::jsonb);
  insert into testcases (problem_id, ordinal, name, input_sha256, output_sha256, input_size, output_size) values
    (1, 0, 'a', repeat('a', 64), repeat('b', 64), 1, 1),
    (1, 1, 'b', repeat('a', 64), repeat('b', 64), 1, 1),
    (1, 2, 'c', repeat('a', 64), repeat('b', 64), 1, 1),
    (2, 0, 'x', repeat('a', 64), repeat('b', 64), 1, 1),
    (2, 1, 'y', repeat('a', 64), repeat('b', 64), 1, 1);
`;

describe('named subtasks migration', () => {
  it('converts positional groups into named subtasks listing the testcase names they covered', async () => {
    const client = new PGlite();
    try {
      const target = await migrateThrough(client, 'named_subtasks');
      await client.exec(fixture);
      await client.exec(await readFile(join(migrations, target), 'utf8'));
      const { rows } = await client.query<{ id: number; subtasks: unknown }>(
        'select id, subtasks from problems order by id',
      );
      expect(rows).toEqual([
        {
          id: 1,
          subtasks: [
            { name: 'Subtask 1', points: 30, testcases: ['a', 'b'] },
            { name: 'Subtask 2', points: 70, testcases: ['c'] },
          ],
        },
        {
          id: 2,
          subtasks: [
            { name: 'Subtask 1', points: 10, testcases: [] },
            { name: 'Subtask 2', points: 90, testcases: ['x', 'y'] },
          ],
        },
      ]);
    } finally {
      await client.close();
    }
  }, 60_000);
});

describe('language families migration', () => {
  it('LanguageFamiliesMigration_VariantLists_WidenToTheirLanguagesInCatalogOrder', async () => {
    const client = new PGlite();
    try {
      const target = await migrateThrough(client, 'language_families');
      await client.exec(`
        insert into users (email, username, password_hash, level) values ('owner@example.com', 'owner', 'x', 8);
        insert into contests (owner_id, title, style, start_at, end_at, register_type, languages) values
          (1, 'any', 'icpc', now(), now(), 0, '{}'),
          (1, 'one', 'icpc', now(), now(), 0, '{cpp}'),
          (1, 'two', 'icpc', now(), now(), 0, '{pypy3,clang-c}'),
          (1, 'many', 'icpc', now(), now(), 0, '{cpp,cpp23,clang-cpp17,java25,py3}');
      `);
      await client.exec(await readFile(join(migrations, target), 'utf8'));
      const { rows } = await client.query<{ languages: string[] }>('select languages from contests order by id');
      expect(rows.map((r) => r.languages)).toEqual([[], ['cpp'], ['c', 'python'], ['cpp', 'java', 'python']]);
    } finally {
      await client.close();
    }
  }, 60_000);
});
