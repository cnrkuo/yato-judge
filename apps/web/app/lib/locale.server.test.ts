// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getLocale } from '~/paraglide/runtime';
import { localeCookie, useUserLocale, withLocale } from './locale.server';

const request = (headers: Record<string, string>) => new Request('http://judge.test/', { headers });

const localeOf = (headers: Record<string, string>) => withLocale(request(headers), async () => getLocale());

describe('withLocale', () => {
  it('serves a request in the language its browser asks for', async () => {
    expect(await localeOf({ 'accept-language': 'zh-HK' })).toBe('zh-TW');
  });

  it('lets the cookie, the user choice, override the browser', async () => {
    expect(await localeOf({ 'accept-language': 'zh-HK', cookie: 'yato_locale=en' })).toBe('en');
  });

  it('ignores a cookie that names no language it offers', async () => {
    expect(await localeOf({ 'accept-language': 'zh-HK', cookie: 'yato_locale=xx' })).toBe('zh-TW');
  });
});

describe('localeCookie', () => {
  it('keeps an explicit language for a year', () => {
    const cookie = localeCookie('zh-TW');
    expect(cookie).toMatch(/yato_locale=zh-TW/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Max-Age=31536000/);
  });

  it('clears the cookie for automatic', () => {
    expect(localeCookie('auto')).toMatch(/Max-Age=0/);
  });
});

describe('useUserLocale', () => {
  const resolve = (headers: Record<string, string>, preference: 'auto' | 'en' | 'zh-TW') => {
    const sent = request(headers);
    return withLocale(sent, async () => ({
      cookie: useUserLocale(sent, preference),
      locale: getLocale(),
    }));
  };

  it("adopts the user's choice and rewrites a cookie that disagrees", async () => {
    expect(await resolve({ cookie: 'yato_locale=en' }, 'zh-TW')).toEqual({
      cookie: localeCookie('zh-TW'),
      locale: 'zh-TW',
    });
  });

  it('follows the browser for automatic, and clears the old cookie', async () => {
    expect(await resolve({ cookie: 'yato_locale=en', 'accept-language': 'zh-HK' }, 'auto')).toEqual({
      cookie: localeCookie('auto'),
      locale: 'zh-TW',
    });
  });

  it('leaves a cookie that already agrees alone', async () => {
    expect(await resolve({ cookie: 'yato_locale=zh-TW' }, 'zh-TW')).toEqual({
      cookie: undefined,
      locale: 'zh-TW',
    });
  });
});
