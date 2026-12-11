import { ORPCError } from '@orpc/client';
import { AccessLevel, ScoreMode } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action, loader } from './problem-edit';

const api = vi.hoisted(() => ({
  problem: {
    get: vi.fn(),
    listTestcases: vi.fn(),
    listAttachments: vi.fn(),
    update: vi.fn(),
    uploadTestdata: vi.fn(),
    clearTestdata: vi.fn(),
    uploadAttachment: vi.fn(),
    deleteAttachment: vi.fn(),
  },
  submission: { rejudgeProblem: vi.fn() },
}));
vi.mock('~/lib/orpc', () => ({ api }));

const post = (fields: Record<string, string | File>) => {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  return action({
    request: new Request('http://judge.test/problems/3/edit', { method: 'POST', body }),
    params: { id: '3' },
  } as unknown as Parameters<typeof action>[0]);
};

/** A complete "save" form; a test changes only the fields it is about. */
const saveForm = (fields: Record<string, string> = {}) => ({
  intent: 'save',
  title: 'Sum',
  content: '',
  contentAccess: String(AccessLevel.OPEN),
  codeviewAccess: String(AccessLevel.HIDDEN),
  tags: '',
  timeLimitMs: '1000',
  memoryLimitMb: '256',
  scoreMode: ScoreMode.AVERAGE,
  subtasks: '',
  checker: '',
  ...fields,
});

const zip = new File(['PK'], 'testdata.zip');

beforeEach(() => {
  for (const group of Object.values(api)) for (const procedure of Object.values(group)) procedure.mockReset();
});

describe('problem editor loader', () => {
  it('turns away those who may not edit the problem', async () => {
    api.problem.get.mockResolvedValue({ id: 3, canEdit: false });
    const thrown = (await loader({
      request: new Request('http://judge.test/problems/3/edit'),
      params: { id: '3' },
    } as unknown as Parameters<typeof loader>[0]).catch((error: unknown) => error)) as Response;
    expect(thrown.status).toBe(403);
  });
});

describe('problem editor action: save', () => {
  it('sends the limits in the units of the API, with checkboxes and line breaks normalised', async () => {
    api.problem.update.mockResolvedValue({ ok: true });
    await post(saveForm({ memoryLimitMb: '0.5', submitOpen: 'on', checker: 'int main() {\r\n}\r\n' }));
    expect(api.problem.update.mock.calls[0]?.[0]).toMatchObject({
      id: 3,
      memoryLimitKb: 512,
      submitOpen: true,
      strictOutput: false,
      checker: 'int main() {\n}\n',
    });
  });

  it('sends the subtasks and tags as parsed from their text boxes', async () => {
    api.problem.update.mockResolvedValue({ ok: true });
    await post(
      saveForm({
        scoreMode: ScoreMode.GROUP_MIN,
        subtasks: 'Small | 40 | small-* sample\nLarge | 60 | *',
        tags: 'Graph, dp',
      }),
    );
    expect(api.problem.update.mock.calls[0]?.[0]).toMatchObject({
      scoreMode: ScoreMode.GROUP_MIN,
      subtasks: [
        { name: 'Small', points: 40, testcases: ['small-*', 'sample'] },
        { name: 'Large', points: 60, testcases: ['*'] },
      ],
      tags: ['dp', 'graph'],
    });
  });

  it('refuses malformed subtasks without saving', async () => {
    const result = await post(saveForm({ subtasks: 'Small | x | s*' }));
    expect([result, api.problem.update.mock.calls.length]).toEqual([
      {
        section: 'statement',
        ok: false,
        error: 'Subtasks must be written one line each as "<name> | <points> | <patterns>"',
      },
      0,
    ]);
  });

  it('refuses tags that are too long without saving', async () => {
    const result = await post(saveForm({ tags: 'x'.repeat(41) }));
    expect([result.ok, api.problem.update.mock.calls.length]).toEqual([false, 0]);
  });

  it('confirms the save', async () => {
    api.problem.update.mockResolvedValue({ ok: true });
    expect(await post(saveForm())).toEqual({ section: 'statement', ok: true, message: 'Problem saved.' });
  });

  it('shows the API refusing the save in the statement card', async () => {
    api.problem.update.mockRejectedValue(new ORPCError('BAD_REQUEST', { message: 'Subtask scoring needs subtasks' }));
    expect(await post(saveForm())).toEqual({
      section: 'statement',
      ok: false,
      error: 'Subtask scoring needs subtasks',
    });
  });
});

describe('problem editor action: testdata', () => {
  it('asks for an archive before uploading', async () => {
    expect(await post({ intent: 'upload-testdata', file: new File([], 'empty.zip') })).toEqual({
      section: 'testdata',
      ok: false,
      error: 'Choose a zip archive first',
    });
  });

  it.each([
    [1, 'Uploaded — the problem now has 1 testcase.'],
    [12, 'Uploaded — the problem now has 12 testcases.'],
  ])('reports an upload of %i testcase(s)', async (testcases, message) => {
    api.problem.uploadTestdata.mockResolvedValue({ testcases });
    expect(await post({ intent: 'upload-testdata', file: zip })).toEqual({ section: 'testdata', ok: true, message });
  });
});

describe('problem editor action: attachments', () => {
  it('asks for a file before uploading', async () => {
    expect(await post({ intent: 'attach', file: new File([], 'empty.png') })).toMatchObject({
      section: 'attachments',
      ok: false,
    });
  });

  it('deletes the attachment named in the form', async () => {
    api.problem.deleteAttachment.mockResolvedValue({ ok: true });
    const result = await post({ intent: 'detach', name: 'figure.png' });
    expect([api.problem.deleteAttachment.mock.calls[0]?.[0], result]).toEqual([
      { problemId: 3, name: 'figure.png' },
      { section: 'attachments', ok: true, message: 'Deleted figure.png.' },
    ]);
  });
});

describe('problem editor action: rejudge', () => {
  it.each([
    [0, 'This problem has no submissions to rejudge.'],
    [1, 'Queued 1 submission for rejudging.'],
    [5, 'Queued 5 submissions for rejudging.'],
  ])('reports %i submission(s) queued', async (count, message) => {
    api.submission.rejudgeProblem.mockResolvedValue({ count });
    expect(await post({ intent: 'rejudge' })).toEqual({ section: 'rejudge', ok: true, message });
  });
});

describe('problem editor action: anything else', () => {
  it('refuses an unknown intent', async () => {
    expect(await post({ intent: 'format-disk' })).toEqual({
      section: 'statement',
      ok: false,
      error: 'Unknown action',
    });
  });
});

describe('problem editor action: confirmations', () => {
  it('confirms that the testcases were removed', async () => {
    api.problem.clearTestdata.mockResolvedValue({ ok: true });
    expect(await post({ intent: 'clear-testdata' })).toEqual({
      section: 'testdata',
      ok: true,
      message: 'All testcases removed.',
    });
  });

  it('names the attachment it uploaded', async () => {
    api.problem.uploadAttachment.mockResolvedValue({ name: 'figure.png' });
    expect(await post({ intent: 'attach', file: new File(['png'], 'figure.png') })).toEqual({
      section: 'attachments',
      ok: true,
      message: 'Uploaded figure.png.',
    });
  });
});
