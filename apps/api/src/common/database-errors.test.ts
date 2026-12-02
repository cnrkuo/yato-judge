import { describe, expect, it } from 'vitest';
import { isUniqueViolation } from './database-errors.js';

describe('isUniqueViolation', () => {
  it("recognises Postgres' unique violation, as the driver throws it or wrapped by Drizzle", () => {
    const pgError = Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
    expect(isUniqueViolation(pgError)).toBe(true);
    expect(isUniqueViolation(Object.assign(new Error('Failed query'), { cause: pgError }))).toBe(true);
  });

  it('is false for anything else', () => {
    expect(isUniqueViolation(Object.assign(new Error('deadlock'), { code: '40P01' }))).toBe(false);
    expect(isUniqueViolation(new Error('boom'))).toBe(false);
    expect(isUniqueViolation('23505')).toBe(false);
  });
});
