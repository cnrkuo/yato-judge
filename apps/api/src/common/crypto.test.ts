import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './crypto.js';

describe('passwords', () => {
  it('round-trips the current scheme', async () => {
    const hash = await hashPassword('correct horse');
    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('matches nothing against a stored hash of another format', async () => {
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });

  it('refuses every password for a stored key that is not a whole one', async () => {
    const hash = await hashPassword('correct horse');
    const [scheme, salt, key] = hash.split('$');
    // Not base64 at all: decodes to nothing, and nothing equals nothing.
    expect(await verifyPassword('anything', `${scheme}$${salt}$!!!!`)).toBe(false);
    // Cut short: a few bytes are guessed in no time.
    expect(await verifyPassword('anything', `${scheme}$${salt}$${key?.slice(0, 4)}`)).toBe(false);
  });
});
