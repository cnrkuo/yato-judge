// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { getLocale } from '~/paraglide/runtime';
import { negotiateLocale } from './locale';
import './locale';

describe('negotiateLocale', () => {
  it.each([
    ['zh-TW', 'zh-TW'],
    ['zh-HK', 'zh-TW'],
    ['zh-Hant-TW', 'zh-TW'],
    ['zh', 'zh-TW'],
    ['zh-Hans-CN;q=0.9', 'zh-TW'],
    ['ZH-tw', 'zh-TW'],
    ['en-US,zh;q=0.8', 'en'],
    ['fr,zh;q=0.5', 'zh-TW'],
    ['fr', 'en'],
    ['*', 'en'],
    ['', 'en'],
    ['en;q=abc', 'en'],
    ['zh;q=0.1,en;q=0.9', 'en'],
  ])('takes %s as %s', (header, locale) => {
    expect(negotiateLocale(header)).toBe(locale);
  });

  it('takes a missing header as English', () => {
    expect(negotiateLocale(undefined)).toBe('en');
    expect(negotiateLocale(null)).toBe('en');
  });
});

describe('the browser strategy', () => {
  it('keeps the language the page was rendered in, not the browser preference', () => {
    document.documentElement.lang = 'zh-TW';
    Object.defineProperty(navigator, 'languages', { configurable: true, value: ['en-US'] });
    expect(getLocale()).toBe('zh-TW');
  });
});
