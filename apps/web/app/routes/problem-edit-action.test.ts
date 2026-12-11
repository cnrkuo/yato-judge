import { describe, expect, it, vi } from 'vitest';
import { action } from './problem-edit';

const server = vi.hoisted(() => ({
  api: {
    problem: {
      uploadAttachment: vi.fn(async ({ file }: { file: File }) => ({ name: file.name, size: file.size })),
      update: vi.fn(async (_input: { id: number; statementPdf: string | null }) => undefined),
      importPackage: vi.fn(async (_input: { problemId?: number; file: File }) => ({ id: 3 })),
    },
  },
}));
vi.mock('~/lib/api.server', () => ({
  api: server.api,
  load: vi.fn(),
  submit: async (_request: Request, call: (options: unknown) => Promise<unknown>) => {
    try {
      return { ok: true, data: await call({ context: {} }) };
    } catch (error) {
      return { ok: false, error: (error as Error).message };
    }
  },
}));

/** Runs the route's action with the given form fields, as a form post would. */
async function post(fields: Record<string, string | File>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  const request = new Request('http://localhost/problems/3/edit', { method: 'POST', body: form });
  return action({ request, params: { id: '3' } } as never);
}

describe('problem editor PDF statement actions', () => {
  it('refuses a missing file', async () => {
    expect(await post({ intent: 'statement-pdf' })).toEqual({
      section: 'pdf',
      ok: false,
      error: 'Choose a PDF first',
    });
  });

  it('refuses a file that is not a PDF', async () => {
    expect(await post({ intent: 'statement-pdf', file: new File(['x'], 'statement.png') })).toMatchObject({
      ok: false,
      error: 'The statement must be a PDF',
    });
    expect(server.api.problem.uploadAttachment).not.toHaveBeenCalled();
  });

  it('uploads the PDF and makes it the statement', async () => {
    expect(await post({ intent: 'statement-pdf', file: new File(['%PDF'], 'Statement.PDF') })).toEqual({
      section: 'pdf',
      ok: true,
      message: 'Uploaded Statement.PDF; it is now the statement.',
    });
    expect(server.api.problem.update.mock.calls[0]?.[0]).toMatchObject({ id: 3, statementPdf: 'Statement.PDF' });
  });

  it('shows the Markdown statement again', async () => {
    expect(await post({ intent: 'statement-markdown' })).toEqual({
      section: 'pdf',
      ok: true,
      message: 'The Markdown statement is shown again.',
    });
    expect(server.api.problem.update.mock.calls[0]?.[0]).toMatchObject({ id: 3, statementPdf: null });
  });
});

describe('problem editor package actions', () => {
  it('asks for a package before replacing the problem', async () => {
    expect(await post({ intent: 'replace-package' })).toEqual({
      section: 'package',
      ok: false,
      error: 'Choose a problem package first',
    });
    expect(server.api.problem.importPackage).not.toHaveBeenCalled();
  });

  it('replaces the problem from the chosen package', async () => {
    const file = new File(['PK'], 'problem.zip');
    expect(await post({ intent: 'replace-package', file })).toEqual({
      section: 'package',
      ok: true,
      message: 'The problem was replaced from the package.',
    });
    expect(server.api.problem.importPackage.mock.calls[0]?.[0]).toMatchObject({ file: expect.any(File), problemId: 3 });
  });
});
