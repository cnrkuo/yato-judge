import { VERDICT_LABEL, Verdict } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { verdictLabel } from './labels';

describe('verdictLabel', () => {
  it('names every verdict, and names it as the contract does in English', () => {
    for (const verdict of Object.values(Verdict)) {
      expect(verdictLabel(verdict)).not.toBe('');
      expect(verdictLabel(verdict)).toBe(VERDICT_LABEL[verdict]);
    }
  });
});
