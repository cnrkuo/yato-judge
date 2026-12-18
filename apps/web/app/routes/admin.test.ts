import { ORPCError } from '@orpc/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action } from './admin';

const api = vi.hoisted(() => ({
  admin: { updateSiteSettings: vi.fn(), importUsers: vi.fn(), createJudge: vi.fn(), resetAllRateLimits: vi.fn() },
}));
vi.mock('~/lib/orpc', () => ({ api }));

const post = (fields: Record<string, string | File>) => {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  return action({
    request: new Request('http://judge.test/admin', { method: 'POST', body }),
  } as unknown as Parameters<typeof action>[0]);
};

const line = (n: number) => `user${n}, user${n}@example.com, secret${n}x`;
const lines = (count: number) => Array.from({ length: count }, (_, i) => line(i + 1)).join('\n');

beforeEach(() => {
  for (const procedure of Object.values(api.admin)) procedure.mockReset();
});

describe('admin action: IP restriction', () => {
  it('turns the restriction on or off as the switch says', async () => {
    api.admin.updateSiteSettings.mockResolvedValue({ ok: true });
    await post({ intent: 'restriction', ipRestriction: 'on' });
    await post({ intent: 'restriction', ipRestriction: 'off' });
    expect(api.admin.updateSiteSettings.mock.calls.map(([input]) => input)).toEqual([
      { ipRestriction: true },
      { ipRestriction: false },
    ]);
  });
});

describe('admin action: introduction', () => {
  it('saves both locales without changing the IP restriction', async () => {
    api.admin.updateSiteSettings.mockResolvedValue({ ok: true });

    const result = await post({
      intent: 'introduction',
      'introduction-en': '  **Hello**  ',
      'introduction-zh-TW': '  **你好**  ',
    });
    expect(api.admin.updateSiteSettings.mock.calls[0]?.[0]).toEqual({
      introductions: { en: '**Hello**', 'zh-TW': '**你好**' },
    });
    expect(result).toMatchObject({ intent: 'introduction', ok: true });
  });
});

describe('admin action: import', () => {
  it('imports the users of a chosen file instead of the pasted text', async () => {
    api.admin.importUsers.mockResolvedValue({ created: 1, errors: [] });
    await post({ intent: 'import', users: line(1), file: new File([line(2)], 'users.csv') });
    expect(api.admin.importUsers.mock.calls[0]?.[0].users.map((u: { username: string }) => u.username)).toEqual([
      'user2',
    ]);
  });

  it('refuses a file over 512 KB without reading it', async () => {
    const big = new File(['x'.repeat(512 * 1024 + 1)], 'users.csv');
    expect(await post({ intent: 'import', file: big })).toMatchObject({
      ok: false,
      error: 'The file is too large; the limit is 512 KB.',
    });
  });

  it('imports nothing when a line is wrong, naming the line', async () => {
    const result = await post({ intent: 'import', users: `${line(1)}\nbroken` });
    expect([result, api.admin.importUsers.mock.calls.length]).toEqual([
      expect.objectContaining({ ok: false, problems: [expect.objectContaining({ line: 2 })] }),
      0,
    ]);
  });

  it('asks for something to import', async () => {
    expect(await post({ intent: 'import', users: '# only a comment' })).toMatchObject({
      ok: false,
      error: 'Choose a file or paste at least one line to import.',
    });
  });

  it('refuses more than 300 users at a time', async () => {
    expect(await post({ intent: 'import', users: lines(301) })).toMatchObject({
      ok: false,
      error: 'Import at most 300 users at a time.',
    });
  });

  it('names the lines of the users the API refused, keeping the text to fix', async () => {
    api.admin.importUsers.mockResolvedValue({
      created: 0,
      errors: [{ index: 1, message: 'Username user3 is already taken' }],
    });
    const text = `${line(1)}\n# a comment\n${line(3)}`;
    expect(await post({ intent: 'import', users: text })).toEqual({
      intent: 'import',
      ok: false,
      error: 'Nothing was imported. Fix these lines and import again:',
      problems: [{ line: 3, message: 'username user3 is already taken' }],
      // Forms send textareas with CRLF line breaks.
      text: text.replaceAll('\n', '\r\n'),
    });
  });

  it.each([
    [1, 'Created 1 account.'],
    [2, 'Created 2 accounts.'],
  ])('reports %i account(s) created', async (created, message) => {
    api.admin.importUsers.mockResolvedValue({ created, errors: [] });
    expect(await post({ intent: 'import', users: lines(created) })).toMatchObject({ ok: true, message });
  });
});

describe('admin action: judges', () => {
  it("shows a new judge's token, once", async () => {
    api.admin.createJudge.mockResolvedValue({ judge: { name: 'judge-01' }, token: 'yato_judge_abc' });
    expect(await post({ name: 'judge-01' })).toEqual({
      intent: 'judge',
      ok: true,
      message: 'Judge "judge-01" registered.',
      token: 'yato_judge_abc',
    });
  });

  it('shows why a judge could not be registered', async () => {
    api.admin.createJudge.mockRejectedValue(new ORPCError('CONFLICT', { message: 'A judge with this name exists' }));
    expect(await post({ name: 'judge-01' })).toEqual({
      intent: 'judge',
      ok: false,
      error: 'A judge with this name exists',
    });
  });
});

describe('admin action: rate limits', () => {
  it('clears every rate limit', async () => {
    api.admin.resetAllRateLimits.mockResolvedValue({ ok: true });
    const result = await post({ intent: 'limits' });
    expect([api.admin.resetAllRateLimits.mock.calls.length, result]).toEqual([
      1,
      { intent: 'limits', ok: true, data: { ok: true }, message: 'Every rate limit has been cleared.' },
    ]);
  });
});
