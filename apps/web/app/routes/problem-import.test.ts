import { UserLevel } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { action, loader } from './problem-import';

const server = vi.hoisted(() => ({
  api: { auth: { me: vi.fn() }, problem: { importPackage: vi.fn() } },
}));
vi.mock('~/lib/api.server', () => ({
  api: server.api,
  load: async (_request: Request, call: (options: unknown) => Promise<unknown>) => call({ context: {} }),
  submit: async (_request: Request, call: (options: unknown) => Promise<unknown>) => {
    try {
      return { ok: true, data: await call({ context: {} }) };
    } catch (error) {
      return { ok: false, error: (error as Error).message };
    }
  },
}));

const visit = () =>
  loader({ request: new Request('http://judge.test/problems/import') } as never).catch((thrown: unknown) => thrown);

const post = (fields: Record<string, string | File> = {}) => {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  return action({ request: new Request('http://judge.test/problems/import', { method: 'POST', body }) } as never);
};

beforeEach(() => {
  server.api.auth.me.mockReset();
  server.api.problem.importPackage.mockReset();
});

describe('problem import page', () => {
  it('sends guests to log in and come back', async () => {
    server.api.auth.me.mockResolvedValue(null);
    expect(((await visit()) as Response).headers.get('Location')).toBe('/login?next=%2Fproblems%2Fimport');
  });

  it('turns away users who are not administrators', async () => {
    server.api.auth.me.mockResolvedValue({ id: 1, level: UserLevel.USER });
    expect(((await visit()) as Response).status).toBe(403);
  });

  it('lets administrators open the form', async () => {
    server.api.auth.me.mockResolvedValue({ id: 1, level: UserLevel.ADMIN });
    expect(await visit()).toBeNull();
  });
});

describe('problem import action', () => {
  it('asks for a package before importing', async () => {
    expect(await post()).toEqual({ ok: false, error: 'Choose a problem package first' });
    expect(server.api.problem.importPackage).not.toHaveBeenCalled();
  });

  it('imports the package and opens the new problem', async () => {
    server.api.problem.importPackage.mockResolvedValue({ id: 12 });
    const response = (await post({ file: new File(['PK'], 'problem.zip') })) as Response;
    expect(response.headers.get('Location')).toBe('/problems/12/edit');
    expect(server.api.problem.importPackage.mock.calls[0]?.[0]).toMatchObject({ file: expect.any(File) });
  });

  it('shows why the API refused the package', async () => {
    server.api.problem.importPackage.mockRejectedValue(new Error('The package has no testcases'));
    expect(await post({ file: new File(['PK'], 'problem.zip') })).toEqual({
      ok: false,
      error: 'The package has no testcases',
    });
  });
});
