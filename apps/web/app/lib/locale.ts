import type { Locale } from '@yato/contract';
import { defineCustomClientStrategy, isServer, overwriteSetLocale } from '~/paraglide/runtime';

/**
 * The language a request is served in: one of the languages the site offers,
 * chosen per user (lib/locale.server).
 *
 * In the browser the page keeps the language the server rendered into
 * `<html lang>`, so hydration always matches. On the server the strategy
 * (lib/locale.server) reads the request instead.
 */
if (!isServer) {
  defineCustomClientStrategy('custom-page', {
    getLocale: () => document.documentElement.lang || undefined,
    setLocale: () => undefined,
  });
  // The page never switches language by itself (a new choice is saved and
  // rendered by the server), and the server alone writes the language cookie.
  // Paraglide would otherwise put the page's language into it on the first
  // message of every page, so the cookie logout clears would come back.
  overwriteSetLocale(() => undefined);
}

/** Each language as it calls itself, for the setting. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  'zh-TW': '繁體中文',
};

/**
 * The language to serve a request asking for `acceptLanguage`: the best
 * ranked language the site offers, and English when it offers none. Any
 * Chinese variant is Traditional Chinese until another Chinese translation
 * exists.
 */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  let best: { locale: Locale; quality: number } | undefined;
  for (const part of (acceptLanguage ?? '').split(',')) {
    const [tag = '', ...parameters] = part.split(';').map((piece) => piece.trim());
    const language = tag.toLowerCase();
    const offered =
      language === 'zh' || language.startsWith('zh-')
        ? 'zh-TW'
        : language === 'en' || language.startsWith('en-')
          ? 'en'
          : undefined;
    if (!offered) continue;
    const quality = parameters.find((parameter) => parameter.startsWith('q='));
    const rank = quality === undefined ? 1 : Number(quality.slice(2));
    const candidate = { locale: offered, quality: Number.isFinite(rank) ? rank : 0 } as const;
    if (!best || candidate.quality > best.quality) best = candidate;
  }
  return best?.locale ?? 'en';
}
