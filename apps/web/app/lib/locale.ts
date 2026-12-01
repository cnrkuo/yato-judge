import type { Locale } from '@yato/contract';
import { defineCustomClientStrategy, isServer } from '~/paraglide/runtime';

/**
 * The interface is in one language for the whole site, which administrators
 * choose on the Admin page. The server renders each request in it
 * (lib/locale.server) and writes it into `<html lang>`; the browser keeps
 * using what the page was rendered in, so hydration always matches.
 */
if (!isServer) {
  defineCustomClientStrategy('custom-site', {
    getLocale: () => document.documentElement.lang || undefined,
    setLocale: () => undefined,
  });
}

/** Each language as it calls itself, for the setting. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  'zh-TW': '繁體中文（台灣）',
};
