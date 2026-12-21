import { LANGUAGE_FAMILIES } from '@yato/contract';
import { type SQL, sql } from 'drizzle-orm';
import { type AnyPgColumn } from 'drizzle-orm/pg-core';

/**
 * The language id (`LanguageFamily`) of a column holding variant ids, as SQL:
 * `case <column> when '<variant>' then '<language>' … end`, with the values
 * bound as parameters. A variant outside the catalog gives null.
 */
export function languageFamilyOf(column: AnyPgColumn | SQL): SQL {
  const branches = LANGUAGE_FAMILIES.flatMap((family) =>
    family.variants.map((variant) => sql`when ${variant} then ${family.id}`),
  );
  return sql`(case ${column} ${sql.join(branches, sql` `)} end)`;
}
