#!/usr/bin/env node
/**
 * The translator's tools, also used by the tests:
 *
 *   pnpm i18n:check          fail on keys English lacks or placeholders that differ
 *   pnpm i18n:todo [locale]  list each message still in English, with its sources
 *
 * A message is a string, or the message format's variants (plural forms):
 * a list of `{ declarations, match }` objects.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Variant = { declarations?: string[]; match: Record<string, string> };
export type Message = string | Variant[];

const webDir = join(import.meta.dirname, '..');
const appDir = join(webDir, 'app');
const messagesDir = join(webDir, 'messages');

/** The placeholders (`{name}`) and declared inputs of a message, sorted and de-duplicated. */
export function placeholders(message: unknown): string[] {
  const texts: string[] = [];
  const declared: string[] = [];
  if (typeof message === 'string') texts.push(message);
  else if (Array.isArray(message)) {
    for (const variant of message as Variant[]) {
      for (const text of Object.values(variant.match ?? {})) texts.push(text);
      for (const line of variant.declarations ?? []) {
        const input = /^input (\w+)$/.exec(line);
        if (input?.[1]) declared.push(input[1]);
      }
    }
  }
  const found = texts.flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name = '']) => name));
  return [...new Set([...found, ...declared])].sort();
}

/**
 * How a translation differs from English: keys English does not have
 * (`unknown`), keys whose placeholders differ (`mismatched`), and keys still
 * missing (`missing`, shown in English and not a failure).
 */
export function compareLocale(
  english: Record<string, unknown>,
  translated: Record<string, unknown>,
): { unknown: string[]; mismatched: string[]; missing: string[] } {
  const keys = (catalogue: Record<string, unknown>) => Object.keys(catalogue).filter((key) => !key.startsWith('$'));
  const source = keys(english);
  const other = keys(translated);
  return {
    unknown: other.filter((key) => !(key in english)),
    mismatched: source.filter(
      (key) => key in translated && placeholders(english[key]).join(',') !== placeholders(translated[key]).join(','),
    ),
    missing: source.filter((key) => !(key in translated)),
  };
}

/** The files among `sources` (path → text) that use `key`, directly or as the API key of `error_<key>`. */
export function usages(key: string, sources: Map<string, string>): string[] {
  const needles = [`m.${key}(`, `m['${key}']`];
  // The error keys are the contract's names; the web's error_* message mirrors one.
  if (!key.startsWith('error_')) needles.push(`error_${key}`);
  return [...sources].filter(([, text]) => needles.some((needle) => text.includes(needle))).map(([path]) => path);
}

function catalogue(locale: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(messagesDir, `${locale}.json`), 'utf8')) as Record<string, unknown>;
}

function settings(): { baseLocale: string; locales: string[] } {
  return JSON.parse(readFileSync(join(webDir, 'project.inlang', 'settings.json'), 'utf8')) as {
    baseLocale: string;
    locales: string[];
  };
}

function sources(dir: string, root = dir): Map<string, string> {
  const found = new Map<string, string>();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'paraglide') for (const [name, text] of sources(path, root)) found.set(name, text);
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
      found.set(relative(root, path), readFileSync(path, 'utf8'));
    }
  }
  return found;
}

/** The English text of a message, for the translator. */
function englishText(message: unknown): string {
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) {
    return (message as Variant[])
      .flatMap((variant) => Object.entries(variant.match ?? {}).map(([form, text]) => `${form}: ${text}`))
      .join(' | ');
  }
  return '';
}

function check(): boolean {
  const { baseLocale, locales } = settings();
  const english = catalogue(baseLocale);
  let failed = false;
  for (const locale of locales.filter((each) => each !== baseLocale)) {
    const comparison = compareLocale(english, catalogue(locale));
    for (const key of comparison.unknown) {
      console.error(`${locale}: ${key} is not a message in ${baseLocale}.json`);
      failed = true;
    }
    for (const key of comparison.mismatched) {
      const expected = placeholders(english[key])
        .map((name) => `{${name}}`)
        .join(', ');
      console.error(`${locale}: ${key} must use the placeholders of English (${expected})`);
      failed = true;
    }
    if (comparison.missing.length > 0) {
      console.log(`${locale}: ${comparison.missing.length} message(s) still shown in English`);
    }
  }
  return failed;
}

function todo(locale: string): void {
  const { baseLocale } = settings();
  const english = catalogue(baseLocale);
  const translated = catalogue(locale);
  const used = sources(appDir);
  const missing = compareLocale(english, translated).missing;
  for (const key of missing) {
    const files = usages(key, used);
    console.log(`\n${key}\n  English: ${englishText(english[key])}`);
    // The error messages are named by the API's keys; the web translates whichever it receives.
    console.log(
      `  Used in: ${
        key.startsWith('error_')
          ? 'the API, through this error key'
          : files.length > 0
            ? files.join(', ')
            : '(nothing in app/ yet)'
      }`,
    );
  }
  console.log(`\n${missing.length} message(s) still need ${locale}.`);
}

const [command, locale = 'zh-TW'] = process.argv.slice(2);
const run = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (run) {
  if (command === 'check') {
    if (check()) process.exitCode = 1;
  } else if (command === 'todo') {
    todo(locale);
  } else {
    console.error('usage: node scripts/i18n.ts check|todo [locale]');
    process.exitCode = 2;
  }
}
