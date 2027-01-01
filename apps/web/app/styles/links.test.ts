import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A link in running text must not rely on colour alone (WCAG 1.4.1). Text
 * sits in <p>, <span> and <div> alike, so the rule is read from app.css:
 * every classless link is underlined. Only a table cell opts out, in the
 * table's own styles (tables.test.ts).
 */

const appCss = readFileSync(join(import.meta.dirname, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every rule that declares a text-decoration, as [selector, value]. */
const decorations = [...appCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selector = '', body = '']) => {
  const value = /text-decoration\s*:\s*([^;]+);/.exec(body)?.[1]?.trim();
  return value ? [[selector.trim().replace(/\s+/g, ' '), value] as const] : [];
});

describe('links in running text', () => {
  it('underlines every classless link by default', () => {
    expect(decorations).toContainEqual([expect.stringMatching(/^(:where\()?a:not\(\[class\]\)\)?$/), 'underline']);
  });

  it('is not limited to paragraphs', () => {
    expect(decorations.filter(([selector]) => /\bp\b/.test(selector) && selector.includes('a:not'))).toEqual([]);
  });

  it('has no exception here', () => {
    const optOuts = decorations.filter(([, value]) => value === 'none').map(([selector]) => selector);
    // Bare `a` is the base; a lone kit class (`.oj-score-link`) styles its own link.
    const rest = optOuts.filter((selector) => selector !== 'a' && !/^\.[\w-]+$/.test(selector));
    expect(rest).toEqual([]);
  });
});
