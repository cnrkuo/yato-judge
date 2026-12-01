import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Locale } from '@yato/contract';
import { describe, expect, it } from 'vitest';

/**
 * The message catalogues (messages/<locale>.json), as translators edit them
 * by hand. English is complete; another language may lag behind, and a
 * missing message is shown in English.
 */

const webDir = join(import.meta.dirname, '..', '..');
const appDir = join(webDir, 'app');
const settings = JSON.parse(readFileSync(join(webDir, 'project.inlang', 'settings.json'), 'utf8')) as {
  baseLocale: string;
  locales: string[];
};

type Message = string | { declarations?: string[]; match: Record<string, string> }[];

function catalogue(locale: string): Record<string, Message> {
  const { $schema: _, ...messages } = JSON.parse(readFileSync(join(webDir, 'messages', `${locale}.json`), 'utf8'));
  return messages;
}

/** The inputs a message takes: `{name}` in its text, and `input name` in its declarations. */
function inputs(message: Message): string[] {
  const texts = typeof message === 'string' ? [message] : message.flatMap((variant) => Object.values(variant.match));
  const declared = typeof message === 'string' ? [] : message.flatMap((variant) => variant.declarations ?? []);
  const names = [
    ...texts.flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name = '']) => name)),
    ...declared.flatMap((line) => /^input (\w+)$/.exec(line)?.slice(1) ?? []),
  ];
  return [...new Set(names)].sort();
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'paraglide' ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

const english = catalogue(settings.baseLocale);

describe('message catalogues', () => {
  it('offers exactly the languages the API accepts, English first', () => {
    expect(settings.baseLocale).toBe(Locale.EN);
    expect([...settings.locales].sort()).toEqual(Object.values(Locale).sort());
  });

  it('uses every English message, so translators translate nothing dead', () => {
    const code = sources(appDir)
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n');
    const used = new Set([...code.matchAll(/\bm\.(\w+)/g)].map(([, key]) => key));
    expect(Object.keys(english).filter((key) => !used.has(key))).toEqual([]);
  });

  for (const locale of settings.locales.filter((each) => each !== settings.baseLocale)) {
    describe(locale, () => {
      const translated = catalogue(locale);

      it('translates only messages that exist in English', () => {
        expect(Object.keys(translated).filter((key) => !(key in english))).toEqual([]);
      });

      it('keeps the inputs of each message', () => {
        const differing = Object.entries(translated).flatMap(([key, message]) => {
          const source = english[key];
          if (source === undefined) return [];
          const extra = inputs(message).filter((name) => !inputs(source).includes(name));
          return extra.length > 0 ? [`${key}: {${extra.join('}, {')}} is not an input of the English message`] : [];
        });
        expect(differing).toEqual([]);
      });
    });
  }
});
