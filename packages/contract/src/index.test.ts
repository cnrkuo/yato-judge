// Imports only the package entry, the way the API and the Web app load the
// contract: the ArkType configuration must take effect through it.
import { describe, expect, it } from 'vitest';
import { BoardSchema, contract, SubmitInputSchema } from './index.js';

describe('package entry', () => {
  it('removes keys a schema does not declare', () => {
    const forged = {
      problemId: 1,
      language: 'cpp',
      code: 'x',
      userId: 5,
      verdict: 20,
      createdAt: '2000-01-01T00:00:00Z',
    };

    expect(SubmitInputSchema['~standard'].validate(forged)).toEqual({
      value: { problemId: 1, language: 'cpp', code: 'x' },
    });
  });

  it('leaves the value it was given as it was, at every depth', () => {
    const user = { id: 3, username: 'ann' };
    const cell = { verdict: 20, score: 100, secret: 'x' };
    const checked = BoardSchema['~standard'].validate({
      id: 1,
      title: 'Class',
      startAt: '2026-01-01T00:00:00Z',
      endAt: '2027-01-01T00:00:00Z',
      owner: user,
      announce: '',
      allowJoin: false,
      canManage: false,
      canJoin: false,
      problems: [{ problemId: 7, title: null, note: '' }],
      rows: [{ user, score: 100, accepted: 1, cells: [cell] }],
    });

    expect(checked).toMatchObject({ value: { rows: [{ cells: [{ verdict: 20, score: 100 }] }] } });
    expect(JSON.stringify(checked)).not.toContain('secret');
    expect(cell).toEqual({ verdict: 20, score: 100, secret: 'x' });
  });

  it('passes an uploaded file through, next to keys it removes', async () => {
    const file = new File(['1 2'], '1.in');
    const checked = await contract.problem.uploadAttachment['~orpc'].inputSchema?.['~standard'].validate({
      problemId: 1,
      file,
      extra: true,
    });

    expect(checked).toEqual({ value: { problemId: 1, file } });
    expect(checked).toHaveProperty('value.file', file);
  });

  it('takes an object without a prototype, and gives one back', () => {
    const sent = Object.assign(Object.create(null), { problemId: 1, language: 'cpp', code: 'x', extra: true });
    const checked = SubmitInputSchema['~standard'].validate(sent) as { value: Record<string, unknown> };

    expect({ ...checked.value }).toEqual({ problemId: 1, language: 'cpp', code: 'x' });
    expect(Object.getPrototypeOf(checked.value)).toBeNull();
  });

  it('does not let a sent `__proto__` add properties', () => {
    const sent = JSON.parse('{"problemId":1,"language":"cpp","code":"x","__proto__":{"admin":true}}');
    const checked = SubmitInputSchema['~standard'].validate(sent) as { value: Record<string, unknown> };

    expect(checked.value.admin).toBeUndefined();
    expect(Object.getPrototypeOf(checked.value)).toBe(Object.prototype);
  });
});
