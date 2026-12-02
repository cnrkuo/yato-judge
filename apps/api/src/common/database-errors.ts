/** Postgres' SQLSTATE for a unique violation. */
const UNIQUE_VIOLATION = '23505';

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

/**
 * Whether a query failed on a unique index: as the `pg` driver throws it, or
 * wrapped by Drizzle (`DrizzleQueryError`, with the driver's error as cause).
 * A check made before an insert can miss a row another request inserts at
 * the same moment; the index has the last word.
 */
export function isUniqueViolation(error: unknown): boolean {
  if (codeOf(error) === UNIQUE_VIOLATION) return true;
  return error instanceof Error && codeOf(error.cause) === UNIQUE_VIOLATION;
}
