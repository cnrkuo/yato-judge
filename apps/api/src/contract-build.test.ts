import { SessionUserSchema } from '@yato/contract';
import { describe, expect, it } from 'vitest';

// The package as the API loads it: built.
describe('the built contract', () => {
  it('drops what a schema does not declare, so no column leaks', () => {
    const row = {
      id: 1,
      username: 'ada',
      email: 'ada@example.com',
      level: 0,
      locale: 'auto',
      theme: 'auto',
      passwordHash: 'secret',
    };
    // The whole output: a rejected row has no passwordHash either.
    expect(SessionUserSchema(row)).toEqual({
      id: 1,
      username: 'ada',
      email: 'ada@example.com',
      level: 0,
      locale: 'auto',
      theme: 'auto',
    });
  });
});
