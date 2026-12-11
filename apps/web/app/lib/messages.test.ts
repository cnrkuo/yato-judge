import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCALES } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { compareLocale } from '../../scripts/i18n';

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

const raw = (locale: string) => readFileSync(join(messagesDir, `${locale}.json`), 'utf8');
const catalogue = (locale: string) => JSON.parse(raw(locale)) as Record<string, unknown>;

describe('message catalogues', () => {
  it('offers exactly the languages the contract does, English first', () => {
    expect(settings.baseLocale).toBe('en');
    expect([...settings.locales].sort()).toEqual([...LOCALES].sort());
  });

  it('holds no Chinese yet: the owner translates, and every message shows in English until then', () => {
    expect(Object.keys(JSON.parse(raw('zh-TW')))).toEqual(['$schema']);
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
