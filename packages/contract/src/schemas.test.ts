import './arktype-config.js';
import { type } from 'arktype';
import { describe, expect, it } from 'vitest';
import { CODE_MAX_LENGTH, INTRODUCTION_MAX_LENGTH, Language, STATEMENT_MAX_LENGTH } from './enums.js';
import {
  AdminUsernameSchema,
  AllowedNetworksSchema,
  AttachmentNameSchema,
  accepts,
  ContestCreateInputSchema,
  ContestUpdateInputSchema,
  IdSchema,
  ImportUsersInputSchema,
  IntroductionsSchema,
  JudgeFetchInputSchema,
  LocalePreferenceSchema,
  PageInputSchema,
  PasswordSchema,
  ProblemTagsSchema,
  ProblemUpdateInputSchema,
  ScoreboardInputSchema,
  SessionSchema,
  SessionUserSchema,
  SiteSettingsSchema,
  SubmitInputSchema,
  TagSchema,
  ThemePreferenceSchema,
  TimestampSchema,
  UpdateProfileInputSchema,
  UsernameSchema,
} from './schemas.js';
import { normalizeTag, splitTags } from './tags.js';

const ok = <T>(result: T | InstanceType<typeof type.errors>) => {
  if (result instanceof type.errors) throw new Error(result.summary);
  return result;
};
const rejects = (result: unknown) => expect(result).toBeInstanceOf(type.errors);

describe('IdSchema', () => {
  it('accepts positive integers, also as strings (multipart form fields)', () => {
    expect(ok(IdSchema(12))).toBe(12);
    expect(ok(IdSchema('12'))).toBe(12);
  });

  it('rejects zero, negatives, fractions and words', () => {
    for (const value of [0, -1, 1.5, 'twelve']) rejects(IdSchema(value));
  });
});

describe('PageInputSchema', () => {
  it('defaults to the first page of 20 and caps the page size', () => {
    expect(ok(PageInputSchema({}))).toEqual({ page: 1, pageSize: 20 });
    rejects(PageInputSchema({ pageSize: 101 }));
    rejects(PageInputSchema({ page: 0 }));
  });
});

describe('account fields', () => {
  it('trims usernames before checking them', () => {
    expect(ok(UsernameSchema('  alice  '))).toBe('alice');
  });

  it('lowercases usernames and allows only a–z, 0–9, dots and underscores', () => {
    expect(ok(UsernameSchema('Alice.Lin'))).toBe('alice.lin');
    for (const name of ['bob_42', 'a.b', 'a..b', '_x_', '7up', 'x'.repeat(30)])
      expect(ok(UsernameSchema(name))).toBe(name);
    for (const name of ['al ice', 'a-b', 'a/b', 'what?', '小明', 'zoë', 'x', 'x'.repeat(31)])
      rejects(UsernameSchema(name));
  });

  it('refuses more than two dots in a row, all digits and only dots', () => {
    for (const name of ['a...b', 'abc....', '12345', '007', '..', '.']) rejects(UsernameSchema(name));
  });

  it('needs passwords of at least six characters', () => {
    rejects(PasswordSchema('12345'));
    expect(ok(PasswordSchema('123456'))).toBe('123456');
  });
});

describe('IntroductionsSchema', () => {
  it('accepts either optional locale and both together', () => {
    expect(ok(IntroductionsSchema({}))).toEqual({});
    expect(ok(IntroductionsSchema({ en: 'Welcome' }))).toEqual({ en: 'Welcome' });
    expect(ok(IntroductionsSchema({ 'zh-TW': '歡迎' }))).toEqual({ 'zh-TW': '歡迎' });
    expect(ok(IntroductionsSchema({ en: 'Welcome', 'zh-TW': '歡迎' }))).toEqual({
      en: 'Welcome',
      'zh-TW': '歡迎',
    });
  });

  it('bounds each locale by the introduction length limit', () => {
    for (const locale of ['en', 'zh-TW'] as const) {
      expect(ok(IntroductionsSchema({ [locale]: 'x'.repeat(INTRODUCTION_MAX_LENGTH) }))).toEqual({
        [locale]: 'x'.repeat(INTRODUCTION_MAX_LENGTH),
      });
      rejects(IntroductionsSchema({ [locale]: 'x'.repeat(INTRODUCTION_MAX_LENGTH + 1) }));
    }
  });
});

describe('SiteSettingsSchema', () => {
  it('requires introductions alongside the IP restriction', () => {
    expect(ok(SiteSettingsSchema({ ipRestriction: false, introductions: {} }))).toEqual({
      ipRestriction: false,
      introductions: {},
    });
    rejects(SiteSettingsSchema({ ipRestriction: false }));
  });
});

describe('SubmitInputSchema', () => {
  const submission = { problemId: 1, language: Language.CPP23, code: 'int main() {}' };

  it('accepts code in a known language', () => {
    expect(ok(SubmitInputSchema(submission))).toEqual(submission);
  });

  it('rejects unknown languages, empty code and code over the size limit', () => {
    rejects(SubmitInputSchema({ ...submission, language: 'brainfuck' }));
    rejects(SubmitInputSchema({ ...submission, code: '' }));
    rejects(SubmitInputSchema({ ...submission, code: 'x'.repeat(CODE_MAX_LENGTH + 1) }));
  });
});

describe('UpdateProfileInputSchema', () => {
  it('takes a self-introduction up to its length limit, or null to remove it', () => {
    expect(ok(UpdateProfileInputSchema({ introduction: 'I like graphs.' }))).toEqual({
      introduction: 'I like graphs.',
    });
    expect(ok(UpdateProfileInputSchema({ introduction: null }))).toEqual({ introduction: null });
    rejects(UpdateProfileInputSchema({ introduction: 'x'.repeat(INTRODUCTION_MAX_LENGTH + 1) }));
  });

  it('takes the language the user chose, automatic included', () => {
    expect(ok(UpdateProfileInputSchema({ locale: 'zh-TW' }))).toEqual({ locale: 'zh-TW' });
    expect(ok(UpdateProfileInputSchema({ locale: 'auto' }))).toEqual({ locale: 'auto' });
    rejects(UpdateProfileInputSchema({ locale: 'zh-CN' }));
  });

  it('takes the theme the user chose, automatic included', () => {
    expect(ok(UpdateProfileInputSchema({ theme: 'light' }))).toEqual({ theme: 'light' });
    expect(ok(UpdateProfileInputSchema({ theme: 'dark' }))).toEqual({ theme: 'dark' });
    expect(ok(UpdateProfileInputSchema({ theme: 'auto' }))).toEqual({ theme: 'auto' });
    rejects(UpdateProfileInputSchema({ theme: 'sepia' }));
  });
});

describe('ThemePreferenceSchema', () => {
  it('accepts automatic, light or dark', () => {
    for (const theme of ['auto', 'light', 'dark']) expect(ok(ThemePreferenceSchema(theme))).toBe(theme);
  });

  it('rejects other themes and values', () => {
    for (const value of ['sepia', 'system', '', null]) rejects(ThemePreferenceSchema(value));
  });
});

describe('LocalePreferenceSchema', () => {
  it('accepts automatic or one of the languages the site offers', () => {
    for (const locale of ['auto', 'en', 'zh-TW']) expect(ok(LocalePreferenceSchema(locale))).toBe(locale);
  });

  it('rejects other languages and values', () => {
    for (const value of ['zh-CN', 'zh', '', null]) rejects(LocalePreferenceSchema(value));
  });
});

describe('SessionUserSchema', () => {
  it("names the user's language and theme, and insists on both", () => {
    const user = { id: 1, username: 'ada', email: 'ada@example.com', level: 0, locale: 'auto', theme: 'auto' };
    expect(ok(SessionUserSchema(user))).toEqual(user);
    rejects(SessionUserSchema({ ...user, locale: undefined }));
    rejects(SessionUserSchema({ ...user, theme: undefined }));
  });
});

describe('SessionSchema', () => {
  const session = {
    id: '4fd1a3f5-3c5e-4a53-9f0c-6d1f0f2f7f10',
    current: true,
    active: true,
    browser: 'Firefox',
    system: 'Windows',
    address: '192.168.222.14',
    createdAt: '2026-12-22T10:00:00.000Z',
    lastActiveAt: null,
  };

  it('drops a token hash that slipped into a session', () => {
    expect(ok(SessionSchema({ ...session, tokenHash: 'secret' }))).toEqual(session);
  });

  it('accepts a session whose use was never recorded', () => {
    const unrecorded = { ...session, browser: null, system: null, address: null, lastActiveAt: null };
    expect(ok(SessionSchema(unrecorded))).toEqual(unrecorded);
  });

  it('refuses an id that is not a UUID', () => {
    rejects(SessionSchema({ ...session, id: '7' }));
  });

  it.each(['createdAt', 'lastActiveAt'])('refuses a time without a UTC offset as %s', (field) => {
    rejects(SessionSchema({ ...session, [field]: '2026-12-22T10:00:00' }));
  });
});

describe('TimestampSchema', () => {
  it('accepts instants with a UTC offset', () => {
    for (const value of [
      '2026-03-01T08:00:00Z',
      '2026-03-01T08:00:00.000Z',
      '2026-03-01T16:00+08:00',
      '2024-02-29T00:00:00Z',
    ]) {
      expect(ok(TimestampSchema(value))).toBe(value);
    }
  });

  it('refuses times without an offset, whose meaning would depend on the server', () => {
    for (const value of ['2026-03-01T08:00', '2026-03-01T08:00:00', '2026-03-01']) rejects(TimestampSchema(value));
  });

  it('refuses dates and times that do not exist', () => {
    for (const value of [
      '2026-02-30T08:00:00Z',
      '2025-02-29T00:00:00Z',
      '2026-03-01T24:00:00Z',
      '2026-13-01T00:00:00Z',
    ]) {
      rejects(TimestampSchema(value));
    }
  });
});

describe('AllowedNetworksSchema', () => {
  it('accepts addresses and networks, IPv4 and IPv6', () => {
    expect(ok(AllowedNetworksSchema(['192.168.222.27', '10.1.5.0/24', 'fd00::/64']))).toHaveLength(3);
  });

  it('rejects anything else, and more than 8 entries', () => {
    rejects(AllowedNetworksSchema(['10.1.5.0/33']));
    rejects(AllowedNetworksSchema(['seat 27']));
    rejects(AllowedNetworksSchema(Array.from({ length: 9 }, (_, i) => `10.1.5.${i + 1}`)));
  });
});

describe('ImportUsersInputSchema', () => {
  const student = (i: number) => ({
    username: `s${i}`,
    email: `s${i}@example.com`,
    password: 'secret1',
    allowedNetworks: [`192.168.222.${(i % 250) + 1}`],
  });

  it('takes up to 300 users at once', () => {
    expect(ok(ImportUsersInputSchema({ users: Array.from({ length: 300 }, (_, i) => student(i)) })).users).toHaveLength(
      300,
    );
    rejects(ImportUsersInputSchema({ users: Array.from({ length: 301 }, (_, i) => student(i)) }));
  });
});

describe('ScoreboardInputSchema', () => {
  it('ScoreboardInputSchema_WithAnElapsedTime_KeepsIt', () => {
    expect(ok(ScoreboardInputSchema({ id: 9, elapsedSec: 3600 }))).toEqual({ id: 9, elapsedSec: 3600 });
  });

  it.each([-1, 1.5])('ScoreboardInputSchema_ElapsedSec%s_IsRejected', (elapsedSec) => {
    rejects(ScoreboardInputSchema({ id: 9, elapsedSec }));
  });
});

describe('accepts', () => {
  it('runs the whole rule, unlike allows', () => {
    expect(accepts(UsernameSchema, 'Ann.Lee')).toBe(true);
    expect(accepts(UsernameSchema, 'a')).toBe(false);
    expect(UsernameSchema.allows('a')).toBe(true);
  });
});

describe('AdminUsernameSchema', () => {
  it('lets administrators give digit-only usernames, such as student numbers', () => {
    expect(ok(AdminUsernameSchema('11003027'))).toBe('11003027');
    expect(ok(AdminUsernameSchema(' 007 '))).toBe('007');
    rejects(UsernameSchema('11003027'));
  });

  it('keeps every other rule', () => {
    for (const name of ['a', 'a...b', '..', 'Ann Lee', 'x'.repeat(31)]) rejects(AdminUsernameSchema(name));
    expect(ok(AdminUsernameSchema('Ann.Lee'))).toBe('ann.lee');
  });
});

describe('tags', () => {
  it('are trimmed, lowercased, with inner spaces collapsed, in any script', () => {
    expect(normalizeTag('  Dynamic \t Programming ')).toBe('dynamic programming');
    expect(normalizeTag('迴圈')).toBe('迴圈');
  });

  it('are read from a comma-separated list, deduplicated and sorted', () => {
    expect(splitTags(' Dynamic   Programming, dp,DP ,, ')).toEqual(['dp', 'dynamic programming']);
  });

  it('are 1–40 characters without commas or control characters', () => {
    expect(accepts(TagSchema, 'a'.repeat(40))).toBe(true);
    for (const bad of ['a'.repeat(41), 'a,b', '   ', 'a\u0007']) expect(accepts(TagSchema, bad), bad).toBe(false);
  });

  it("are a problem's list: normalised, deduplicated, sorted, at most 20", () => {
    expect(ok(ProblemTagsSchema(['B', 'a', 'b']))).toEqual(['a', 'b']);
    const many = Array.from({ length: 21 }, (_, i) => `t${i}`);
    expect(ProblemTagsSchema(many)).toBeInstanceOf(type.errors);
  });
});

describe('AttachmentNameSchema', () => {
  it('accepts plain names, including ones starting with _ or -', () => {
    for (const name of ['a.png', '_x', '-y', 'figure-1.png'])
      expect(accepts(AttachmentNameSchema, name), name).toBe(true);
  });

  it('refuses names starting with a dot, path separators and overlong names', () => {
    for (const name of ['.', '..', '.hidden', 'a/b', 'a\\b', 'x'.repeat(65)])
      expect(accepts(AttachmentNameSchema, name), name).toBe(false);
  });
});

describe('ProblemUpdateInputSchema PDF statement', () => {
  it('clears the PDF statement with null', () => {
    expect(ok(ProblemUpdateInputSchema({ id: 1, statementPdf: null }))).toEqual({ id: 1, statementPdf: null });
  });

  it('takes an attachment name', () => {
    expect(ok(ProblemUpdateInputSchema({ id: 1, statementPdf: 'a.pdf' }))).toEqual({ id: 1, statementPdf: 'a.pdf' });
  });

  it('refuses a name that could escape the problem folder', () => {
    rejects(ProblemUpdateInputSchema({ id: 1, statementPdf: '../x.pdf' }));
    rejects(ProblemUpdateInputSchema({ id: 1, statementPdf: '.hidden.pdf' }));
  });

  it('takes a statement up to its length limit', () => {
    expect(accepts(ProblemUpdateInputSchema, { id: 1, content: 'x'.repeat(STATEMENT_MAX_LENGTH) })).toBe(true);
    rejects(ProblemUpdateInputSchema({ id: 1, content: 'x'.repeat(STATEMENT_MAX_LENGTH + 1) }));
  });
});

describe('JudgeFetchInputSchema', () => {
  it('accepts the features a judge announces, including ones this API does not know, so a newer judge still fetches', () => {
    expect(accepts(JudgeFetchInputSchema, { languages: ['cpp'], features: ['interactive'] })).toBe(true);
    expect(accepts(JudgeFetchInputSchema, { features: ['interactive', 'some-later-feature'] })).toBe(true);
  });

  it('rejects empty, overlong or too many features', () => {
    expect(accepts(JudgeFetchInputSchema, { features: [''] })).toBe(false);
    expect(accepts(JudgeFetchInputSchema, { features: ['x'.repeat(33)] })).toBe(false);
    expect(accepts(JudgeFetchInputSchema, { features: Array.from({ length: 17 }, (_, i) => `f${i}`) })).toBe(false);
  });

  it('JudgeFetchInput_WithVariants_AcceptsAReportPerVariant', () => {
    const variants = [
      {
        language: 'cpp',
        toolchain: 'GCC',
        version: '14.2.0',
        compile: ['/usr/bin/g++', '-std=gnu++17', '-O2', '-o', 'main', 'main.cpp'],
      },
      { language: 'py3' },
    ];
    expect(accepts(JudgeFetchInputSchema, { variants })).toBe(true);
  });

  it.each([
    ['65 variants', { variants: Array.from({ length: 65 }, () => ({ language: 'cpp' })) }],
    ['65 compile arguments', { variants: [{ language: 'cpp', compile: Array.from({ length: 65 }, () => 'x') }] }],
    ['a 257-character argument', { variants: [{ language: 'cpp', compile: ['x'.repeat(257)] }] }],
    ['a 33-character toolchain', { variants: [{ language: 'cpp', toolchain: 'x'.repeat(33) }] }],
    ['an unknown language', { variants: [{ language: 'cobol' }] }],
  ])('JudgeFetchInput_OutOfBoundsVariant_IsRejected (%s)', (_name, input) => {
    expect(accepts(JudgeFetchInputSchema, input)).toBe(false);
  });
});

describe('contest inputs', () => {
  const cup = { title: 'Cup', startAt: '2026-06-01T08:00:00Z', endAt: '2026-06-01T13:00:00Z' };

  it('keep the C++ reference closed in a new contest unless asked', () => {
    expect(ContestCreateInputSchema.assert(cup).cppReference).toBe(false);
    expect(ContestCreateInputSchema.assert({ ...cup, cppReference: true }).cppReference).toBe(true);
  });

  it('change the C++ reference in an update only when it is named', () => {
    expect(ContestUpdateInputSchema.assert({ id: 1, cppReference: true }).cppReference).toBe(true);
    expect(ContestUpdateInputSchema.assert({ id: 1, title: 'Cup' })).not.toHaveProperty('cppReference');
  });
});

describe('JudgeFetchInputSchema older judges', () => {
  it('JudgeFetchInput_FromAnOlderJudge_IsAcceptedWithoutItsToolchains', () => {
    const input = { languages: ['cpp'], toolchains: [{ name: 'GCC', version: '14.2.0', standard: 'C11' }] };

    const output = JudgeFetchInputSchema(input);

    expect(output).toEqual({ languages: ['cpp'] });
  });
});
