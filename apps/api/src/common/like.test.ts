import { describe, expect, it } from 'vitest';
import { likePattern } from './like.js';

describe('likePattern', () => {
  it('matches the text literally anywhere, wildcards and backslashes included', () => {
    expect(likePattern('50%_a\\b')).toBe('%50\\%\\_a\\\\b%');
  });
});
