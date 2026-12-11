import { describe, expect, it } from 'vitest';
import { compareLocale, placeholders, usages } from './i18n';

describe('placeholders', () => {
  it('finds each placeholder once, in order, however often it appears', () => {
    expect(placeholders('Up to {limitMb} MB, {limitMb} max')).toEqual(['limitMb']);
  });

  it('looks through every variant of a plural message', () => {
    const message = [
      {
        declarations: ['input count', 'local countPlural = count: plural'],
        selectors: ['countPlural'],
        match: { 'countPlural=one': '{count} problem', 'countPlural=other': '{count} problems' },
      },
    ];
    expect(placeholders(message)).toEqual(['count']);
  });
});

describe('compareLocale', () => {
  it('names a translation whose placeholder differs from the English one', () => {
    expect(compareLocale({ a: 'x {n}' }, { a: 'y {N}' }).mismatched).toEqual(['a']);
  });

  it('names keys a translation does not have, and keys it does not need', () => {
    expect(compareLocale({ a: 'x {n}' }, { b: 'z' })).toEqual({ unknown: ['b'], mismatched: [], missing: ['a'] });
  });

  it('checks the placeholder of every plural variant', () => {
    const english = {
      a: [{ declarations: ['input count'], match: { one: '{count} problem', other: '{count} problems' } }],
    };
    const translated = {
      a: [{ declarations: ['input count'], match: { one: '{cnt} item', other: '{count} items' } }],
    };
    expect(compareLocale(english, translated).mismatched).toEqual(['a']);
  });

  it('ignores the schema line', () => {
    expect(compareLocale({ $schema: 'x', a: 'b' }, { $schema: 'y', a: 'c' })).toEqual({
      unknown: [],
      mismatched: [],
      missing: [],
    });
  });
});

describe('usages', () => {
  const sources = new Map([
    ['routes/home.tsx', 'm.nav_home()'],
    ['routes/problem.tsx', "m['problem_title']()"],
    ['routes/login.tsx', 'error_login_wrong_credentials'],
  ]);

  it('names the files that call a message', () => {
    expect(usages('nav_home', sources)).toEqual(['routes/home.tsx']);
    expect(usages('problem_title', sources)).toEqual(['routes/problem.tsx']);
  });

  it('finds the error message an API key names', () => {
    expect(usages('login_wrong_credentials', sources)).toEqual(['routes/login.tsx']);
  });
});
