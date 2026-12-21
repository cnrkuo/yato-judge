import { LANGUAGES } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { highlight } from './highlight.server';

describe('highlight', () => {
  it.each(LANGUAGES)('highlight_ForJudgeLanguage%s_ColoursKeywords', async (language) => {
    const html = await highlight('return 0', language);

    expect(html).toContain('color:var(--shiki-token-keyword)">return</span>');
  });
});
