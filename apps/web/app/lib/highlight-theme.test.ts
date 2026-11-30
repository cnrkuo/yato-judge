import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { highlightTheme, resolveTheme } from './highlight-theme';

const palette: Record<string, string> = {
  '--shiki-foreground': '#dee2e6',
  '--shiki-background': '#161b22',
  '--shiki-token-comment': '#a3acb6',
  '--shiki-token-keyword': '#d2a8ff',
  '--shiki-token-string': '#7ee787',
  '--shiki-token-string-expression': '#7ee787',
  '--shiki-token-constant': '#f2cc60',
  '--shiki-token-function': '#79c0ff',
  '--shiki-token-parameter': '#ffffff',
  '--shiki-token-punctuation': '#dee2e6',
  '--shiki-token-link': '#6ea8fe',
};

const ruleFor = (theme: typeof highlightTheme, scope: string) =>
  theme.tokenColors?.find((rule) => (Array.isArray(rule.scope) ? rule.scope : [rule.scope]).includes(scope));

describe('the shared syntax theme', () => {
  it('names CSS variables, not colours', () => {
    expect(ruleFor(highlightTheme, 'keyword')?.settings.foreground).toBe('var(--shiki-token-keyword)');
    expect(highlightTheme.colors?.['editor.foreground']).toBe('var(--shiki-foreground)');
  });

  it('resolves every variable it has a colour for, and keeps the scopes and font styles', () => {
    const theme = resolveTheme(highlightTheme, (name) => palette[name]);
    expect(JSON.stringify(theme)).not.toContain('var(');
    expect(ruleFor(theme, 'keyword')?.settings.foreground).toBe('#d2a8ff');
    expect(ruleFor(theme, 'comment')?.settings.foreground).toBe('#a3acb6');
    expect(ruleFor(theme, 'entity.name.function')?.settings.foreground).toBe('#79c0ff');
    expect(ruleFor(theme, 'emphasis')?.settings).toEqual({ fontStyle: 'italic' });
    expect(theme.colors?.['editor.foreground']).toBe('#dee2e6');
    expect(theme.name).toBe(highlightTheme.name);
  });

  it('leaves out colours whose variable has none, and rules left with nothing', () => {
    const theme = resolveTheme(highlightTheme, (name) => palette[name]);
    // --shiki-token-inserted is not defined by the stylesheet.
    expect(ruleFor(theme, 'markup.inserted')).toBeUndefined();
    expect(theme.colors?.['terminal.ansiRed']).toBeUndefined();
    // A rule that also has a font style keeps it.
    expect(ruleFor(theme, 'meta.link.inline.markdown')?.settings).toEqual({
      fontStyle: 'underline',
      foreground: '#6ea8fe',
    });
  });

  it('is the one theme both the server and the code editor highlight with', () => {
    const appDir = join(import.meta.dirname, '..');
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [],
      );
    const sources = files(appDir).filter((path) => !path.endsWith('.test.ts'));
    const using = (pattern: RegExp) =>
      sources.filter((path) => pattern.test(readFileSync(path, 'utf8'))).map((path) => relative(appDir, path));
    expect(using(/createCssVariablesTheme\(/)).toEqual(['lib/highlight-theme.ts']);
    expect(using(/import \{[^}]*\bhighlightTheme\b[^}]*\} from '[^']*highlight-theme'/).sort()).toEqual([
      'lib/highlight.server.ts',
      'ui/code-editor.client.ts',
    ]);
  });
});
