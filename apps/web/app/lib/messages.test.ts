import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ERROR_PARAM_NAMES, ERROR_PARAMS, LOCALES } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { compareLocale, placeholders, usages } from '../../scripts/i18n';

/**
 * The message catalogues (messages/<locale>.json), as the owner translates
 * them by hand. English is complete; another language may lag, and a message
 * it lacks is shown in English.
 */

const webDir = join(import.meta.dirname, '..', '..');
const messagesDir = join(webDir, 'messages');
const settings = JSON.parse(readFileSync(join(webDir, 'project.inlang', 'settings.json'), 'utf8')) as {
  baseLocale: string;
  locales: string[];
};

const appDir = join(webDir, 'app');
const raw = (locale: string) => readFileSync(join(messagesDir, `${locale}.json`), 'utf8');

/** The source files under app/, with their text, as `usages` expects them. */
function sources(dir: string, found = new Map<string, string>()): Map<string, string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'paraglide') sources(path, found);
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') && !entry.name.endsWith('.d.ts')) {
      found.set(path.slice(appDir.length + 1), readFileSync(path, 'utf8'));
    }
  }
  return found;
}
const catalogue = (locale: string) => JSON.parse(raw(locale)) as Record<string, unknown>;

describe('message catalogues', () => {
  it('offers exactly the languages the contract does, English first', () => {
    expect(settings.baseLocale).toBe('en');
    expect([...settings.locales].sort()).toEqual([...LOCALES].sort());
  });

  it('translates every English message into zh-TW', () => {
    const translated = catalogue('zh-TW');
    const missing = Object.keys(catalogue(settings.baseLocale)).filter(
      (key) => !key.startsWith('$') && !(key in translated),
    );
    expect(missing).toEqual([]);
  });

  it('uses every English message, so translators translate nothing dead', () => {
    const unused = Object.keys(catalogue(settings.baseLocale)).filter(
      (key) => !key.startsWith('$') && !key.startsWith('error_') && usages(key, sources(appDir)).length === 0,
    );
    expect(unused).toEqual([]);
  });

  it("names every API error the web may translate, with that key's own parameters", () => {
    const english = catalogue(settings.baseLocale);
    for (const key of Object.keys(ERROR_PARAMS) as (keyof typeof ERROR_PARAMS)[]) {
      const message = english[`error_${key}`];
      expect(message, `error_${key} is missing`).toBeDefined();
      expect(placeholders(message)).toEqual(ERROR_PARAM_NAMES[key]);
    }
  });

  it('translates only English keys, and keeps every placeholder', () => {
    const english = catalogue(settings.baseLocale);
    for (const file of readdirSync(messagesDir)) {
      if (!file.endsWith('.json') || file === `${settings.baseLocale}.json`) continue;
      const locale = file.slice(0, -'.json'.length);
      const { unknown, mismatched } = compareLocale(english, catalogue(locale));
      expect(unknown).toEqual([]);
      expect(mismatched).toEqual([]);
    }
  });
});
