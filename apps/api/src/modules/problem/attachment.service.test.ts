import { describe, expect, it } from 'vitest';
import { BadRequestError, NotFoundError } from '../../common/errors.js';
import type { StorageService } from '../../storage/storage.service.js';
import { admin, fake, user } from '../../testing/fixtures.js';
import { AttachmentService } from './attachment.service.js';
import type { ProblemRepository } from './problem.repository.js';
import type { ProblemService } from './problem.service.js';

function service(problems: Partial<Record<keyof ProblemRepository, unknown>> = {}) {
  return new AttachmentService(
    fake<ProblemService>({ editable: async () => ({ problem: { statementPdf: null } }), access: async () => ({}) }),
    fake<ProblemRepository>({ upsertAttachment: async () => undefined, ...problems }),
    fake<StorageService>({
      put: async () => undefined,
      get: async () => Buffer.from('data'),
      delete: async () => undefined,
    }),
  );
}

describe('AttachmentService', () => {
  it('accepts plain file names', async () => {
    await expect(service().upload(admin, 1, new File(['x'], 'figure-1.png'))).resolves.toEqual({
      name: 'figure-1.png',
      size: 1,
    });
  });

  it('rejects names that could escape the problem folder or hide the file', async () => {
    for (const name of ['../secret', '.hidden', 'a b.png', 'x'.repeat(65)]) {
      await expect(service().upload(admin, 1, new File(['x'], name))).rejects.toThrow(BadRequestError);
    }
  });

  it('rejects files over 32 MB', async () => {
    const file = new File(['x'], 'big.bin');
    Object.defineProperty(file, 'size', { value: 32 * 1024 * 1024 + 1 });
    await expect(service().upload(admin, 1, file)).rejects.toThrow(BadRequestError);
  });

  it('reports deleting an attachment that is not on record', async () => {
    await expect(service({ deleteAttachment: async () => false }).delete(admin, 1, 'gone.png')).rejects.toThrow(
      NotFoundError,
    );
  });

  it('only serves attachments that are on record', async () => {
    await expect(service({ hasAttachment: async () => false }).get(user, 1, 'figure.png')).rejects.toThrow(
      NotFoundError,
    );
    const file = await service({ hasAttachment: async () => true }).get(user, 1, 'figure.png');
    expect(await file.text()).toBe('data');
  });
});

describe('AttachmentService PDF statement', () => {
  const deleting = (statementPdf: string | null) => {
    const patches: unknown[] = [];
    const service = new AttachmentService(
      fake<ProblemService>({
        editable: async () => ({ problem: { id: 7, statementPdf }, owner: {} }),
      }),
      fake<ProblemRepository>({
        deleteAttachment: async () => true,
        update: async (_id: number, patch: unknown) => void patches.push(patch),
      }),
      fake<StorageService>({ delete: async () => undefined }),
    );
    return { patches, service };
  };

  it('shows the Markdown statement again when its PDF is deleted', async () => {
    const { patches, service } = deleting('s.pdf');
    await service.delete(admin, 7, 's.pdf');
    expect(patches).toEqual([{ statementPdf: null }]);
  });

  it('leaves the statement alone when another attachment is deleted', async () => {
    const { patches, service } = deleting('s.pdf');
    await service.delete(admin, 7, 'figure.png');
    expect(patches).toEqual([]);
  });

  it('deletes nothing when the statement reference cannot be cleared', async () => {
    const deleted: string[] = [];
    const service = new AttachmentService(
      fake<ProblemService>({ editable: async () => ({ problem: { id: 7, statementPdf: 's.pdf' }, owner: {} }) }),
      fake<ProblemRepository>({
        deleteAttachment: async () => {
          deleted.push('row');
          return true;
        },
        update: async () => {
          throw new Error('database down');
        },
      }),
      fake<StorageService>({ delete: async () => void deleted.push('file') }),
    );
    await expect(service.delete(admin, 7, 's.pdf')).rejects.toThrow('database down');
    expect(deleted).toEqual([]);
  });
});
