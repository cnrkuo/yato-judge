import { AsyncLocalStorage } from 'node:async_hooks';
import { baseLocale, type Locale, overwriteServerAsyncLocalStorage } from '~/paraglide/runtime';
import { api } from './api.server';

/**
 * Every request is served in the site's language, an administrators'
 * setting stored by the API. Messages read it from this per-request store,
 * so loaders, actions and rendering all agree.
 */
const store = new AsyncLocalStorage<{ locale?: Locale; origin?: string; messageCalls?: Set<string> }>();
overwriteServerAsyncLocalStorage(store);

/** The setting rarely changes: ask the API at most this often. */
const CACHE_MS = 10_000;
let cached: { locale: Locale; at: number } | undefined;

export async function siteLocale(): Promise<Locale> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.locale;
  try {
    const { locale } = await api.site.settings();
    cached = { locale, at: Date.now() };
    return locale;
  } catch {
    // The API is unreachable: keep the last known language.
    return cached?.locale ?? baseLocale;
  }
}

/** After an administrator changed the setting: the next request asks again. */
export function forgetSiteLocale(): void {
  cached = undefined;
}

/** Runs the rest of a request in the site's language. */
export async function withSiteLocale<T>(next: () => Promise<T>): Promise<T> {
  return store.run({ locale: await siteLocale() }, next);
}
