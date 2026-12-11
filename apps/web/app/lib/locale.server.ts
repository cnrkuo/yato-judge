import { AsyncLocalStorage } from 'node:async_hooks';
import type { Locale, LocalePreference } from '@yato/contract';
import {
  defineCustomServerStrategy,
  extractLocaleFromRequestAsync,
  overwriteServerAsyncLocalStorage,
} from '~/paraglide/runtime';
import { negotiateLocale } from './locale';
import { cookieSecure } from './session.server';

/**
 * Every request is served in one language, held here so messages read the
 * same one in loaders, actions and rendering.
 */
const store = new AsyncLocalStorage<{ locale?: Locale }>();
overwriteServerAsyncLocalStorage(store);

/** The browser's `Accept-Language`, the choice of a visitor who has not chosen. */
defineCustomServerStrategy('custom-browser', {
  getLocale: (request) => (request ? negotiateLocale(request.headers.get('Accept-Language')) : undefined),
});

const YEAR_SECONDS = 60 * 60 * 24 * 365;

/** Runs `next` — the rest of the request — in the language Paraglide picks for it. */
export async function withLocale<T>(request: Request, next: () => Promise<T>): Promise<T> {
  const locale = await extractLocaleFromRequestAsync(request);
  return store.run({ locale }, next);
}

/**
 * The `Set-Cookie` value that puts `preference` in the `yato_locale` cookie.
 * The cookie is written by hand: React Router's `createCookie` encodes its
 * value, and Paraglide would then not recognise the locale. `auto` clears it.
 */
export function localeCookie(preference: LocalePreference): string {
  const automatic = preference === 'auto';
  const parts = [
    `yato_locale=${automatic ? '' : preference}`,
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${automatic ? 0 : YEAR_SECONDS}`,
  ];
  if (cookieSecure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Serves the current request in the signed-in user's chosen language and
 * keeps the cookie in step with it. Returns the `Set-Cookie` value when the
 * cookie disagreed, and `undefined` when it already does.
 */
export function useUserLocale(request: Request, preference: LocalePreference): string | undefined {
  const locale = preference === 'auto' ? negotiateLocale(request.headers.get('Accept-Language')) : preference;
  const current = store.getStore();
  if (current) current.locale = locale;

  const stored = request.headers
    .get('Cookie')
    ?.split(';')
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith('yato_locale='))
    ?.slice('yato_locale='.length);
  if (preference === 'auto') return stored ? localeCookie('auto') : undefined;
  return stored === preference ? undefined : localeCookie(preference);
}
