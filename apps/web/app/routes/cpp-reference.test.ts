import { ORPCError } from '@orpc/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loader } from './cpp-reference';

const api = vi.hoisted(() => ({ contest: { checkReferenceAccess: vi.fn() } }));
const referenceFile = vi.hoisted(() => vi.fn());
vi.mock('~/lib/orpc', () => ({ api }));
vi.mock('~/lib/cpp-reference.server', () => ({ referenceFile }));

/** What the loader throws for `path`. Navigating inside the app, React Router requests `<path>.data` for it. */
const visit = (path: string, suffix = '') =>
  loader({
    request: new Request(`http://judge.test${path}${suffix}`),
    url: new URL(`http://judge.test${path}`),
    params: {},
  } as unknown as Parameters<typeof loader>[0]).then(
    () => 'nothing thrown',
    (thrown: unknown) => thrown,
  );

/** Where a thrown redirect leads, and whether the browser loads that address as a page of its own. */
const leadsTo = (thrown: unknown) => {
  const { headers } = thrown as Response;
  return [headers.get('Location'), headers.get('X-Remix-Reload-Document')];
};

beforeEach(() => {
  api.contest.checkReferenceAccess.mockReset().mockResolvedValue({ ok: true });
  referenceFile.mockReset().mockImplementation(async (path: string) => {
    return path === '/reference/en/index.html'
      ? { body: Buffer.from(''), type: 'text/html; charset=utf-8' }
      : undefined;
  });
});

describe('C++ reference loader', () => {
  it('sends guests to log in and come back', async () => {
    api.contest.checkReferenceAccess.mockRejectedValue(new ORPCError('UNAUTHORIZED'));
    expect(leadsTo(await visit('/reference/en/index.html'))[0]).toBe('/login?next=%2Freference%2Fen%2Findex.html');
  });

  it.each(['/reference/en/index.html', '/reference/en/nowhere.html', '/reference'])(
    'says why the book is closed, whatever the address: %s',
    async (path) => {
      api.contest.checkReferenceAccess.mockRejectedValue(
        new ORPCError('FORBIDDEN', { message: 'Closed', data: { key: 'contest_reference_closed', params: {} } }),
      );
      expect(await visit(path)).toMatchObject({
        init: { status: 403 },
        data: 'The C++ reference is open only during a contest that allows it',
      });
    },
  );

  it('opens a page reached inside the app, as after logging in, as a page of its own', async () => {
    expect(leadsTo(await visit('/reference/en/index.html', '.data'))).toEqual(['/reference/en/index.html', 'true']);
  });

  it('leads /reference to the front page', async () => {
    expect(leadsTo(await visit('/reference'))).toEqual(['/reference/en/index.html', 'true']);
  });

  it('shows Not found for a page the book does not have', async () => {
    expect(((await visit('/reference/en/nowhere.html')) as Response).status).toBe(404);
  });
});
