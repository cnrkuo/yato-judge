import { ORPCError } from '@orpc/client';
import { Verdict } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action, loader } from './submission';

const api = vi.hoisted(() => ({ submission: { get: vi.fn(), setComment: vi.fn() } }));
vi.mock('~/lib/orpc', async () => {
  // The query bindings stay real; only the client under them is fake.
  const { createTanstackQueryUtils } = await import('@orpc/tanstack-query');
  return { api, orpc: createTanstackQueryUtils(api as never) };
});

const open = (url: string) =>
  loader({ request: new Request(url), params: { id: '41' } } as unknown as Parameters<typeof loader>[0]).catch(
    (thrown: unknown) => thrown,
  );

const review = (fields: Record<string, string>) =>
  action({
    request: new Request('http://judge.test/submissions/41', { method: 'POST', body: new URLSearchParams(fields) }),
    params: { id: '41' },
  } as unknown as Parameters<typeof action>[0]);

const submission = { id: 41, code: 'print(3)', language: 'py3', verdict: Verdict.WJ };

beforeEach(() => {
  api.submission.get.mockReset();
  api.submission.setComment.mockReset().mockResolvedValue({ ok: true });
});

describe('submission loader', () => {
  it('waits for a submission that was just sent and is still being written', async () => {
    api.submission.get.mockRejectedValueOnce(new ORPCError('NOT_FOUND')).mockResolvedValue(submission);
    expect(await open('http://judge.test/submissions/41?new=1')).toMatchObject({ id: 41 });
  });

  it('answers 404 at once for a submission that was not just sent', async () => {
    api.submission.get.mockRejectedValue(new ORPCError('NOT_FOUND', { message: 'Submission not found' }));
    expect(await open('http://judge.test/submissions/41')).toMatchObject({ init: { status: 404 } });
  });

  it('highlights the code, and leaves it out for viewers who may not read it', async () => {
    api.submission.get.mockResolvedValueOnce(submission).mockResolvedValueOnce({ ...submission, code: null });
    const [shown, hidden] = [
      await open('http://judge.test/submissions/41'),
      await open('http://judge.test/submissions/41'),
    ];
    expect([(shown as { codeHtml: string }).codeHtml, (hidden as { codeHtml: null }).codeHtml]).toEqual([
      expect.stringContaining('print'),
      null,
    ]);
  });
});

describe('submission action', () => {
  it('stores the comment with the chosen verdict', async () => {
    await review({ comment: 'Looks right', verdict: String(Verdict.AC) });
    expect(api.submission.setComment.mock.calls[0]?.[0]).toEqual({
      id: 41,
      comment: 'Looks right',
      verdict: Verdict.AC,
    });
  });

  it('keeps the verdict when the form names none it knows', async () => {
    await review({ comment: '', verdict: 'keep' });
    expect(api.submission.setComment.mock.calls[0]?.[0]).toEqual({ id: 41, comment: '', verdict: undefined });
  });
});
