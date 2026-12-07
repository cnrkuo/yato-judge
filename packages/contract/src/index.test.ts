// Imports only the package entry, the way the API and the Web app load the
// contract: the ArkType configuration must take effect through it.
import { describe, expect, it } from 'vitest';
import { SubmitInputSchema } from './index.js';

describe('package entry', () => {
  it('removes keys a schema does not declare', () => {
    const forged = {
      problemId: 1,
      language: 'cpp',
      code: 'x',
      userId: 5,
      verdict: 20,
      createdAt: '2000-01-01T00:00:00Z',
    };

    expect(SubmitInputSchema['~standard'].validate(forged)).toEqual({
      value: { problemId: 1, language: 'cpp', code: 'x' },
    });
  });
});
