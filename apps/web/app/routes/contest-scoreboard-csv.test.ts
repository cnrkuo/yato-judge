import { ContestStyle } from '@yato/contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loader } from './contest-scoreboard-csv';

const api = vi.hoisted(() => ({ contest: { scoreboard: vi.fn() } }));
vi.mock('~/lib/orpc', () => ({ api }));

const row = (overrides: Record<string, unknown> = {}) => ({
  rank: 1,
  user: { id: 1, username: 'alice' },
  cells: [],
  solved: 0,
  penalty: 0,
  score: 0,
  solveSeconds: 0,
  firstBloods: 0,
  rejected: 0,
  runTimeMs: 0,
  memoryKb: 0,
  ...overrides,
});

/** The CSV's bytes, and its lines without the byte-order mark (which TextDecoder drops). */
async function csvFor(board: { style: string; problems: { tag: string }[]; rows: ReturnType<typeof row>[] }) {
  api.contest.scoreboard.mockResolvedValue(board);
  const response = await loader({
    request: new Request('http://judge.test/contests/4/scoreboard.csv'),
    params: { id: '4' },
  } as unknown as Parameters<typeof loader>[0]);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const lines = new TextDecoder().decode(bytes).trimEnd().split('\r\n');
  return { response, bytes, lines };
}

beforeEach(() => {
  api.contest.scoreboard.mockReset();
});

describe('scoreboard CSV loader', () => {
  it('writes ICPC cells as attempts/minute of the solve, or attempts/-- when unsolved', async () => {
    const { lines } = await csvFor({
      style: ContestStyle.ICPC,
      problems: [{ tag: 'A' }, { tag: 'B' }, { tag: 'C' }],
      rows: [
        row({
          cells: [
            { accepted: true, solvedSeconds: 125, attempts: 2, score: 0 },
            { accepted: false, solvedSeconds: null, attempts: 3, score: 0 },
            { accepted: false, solvedSeconds: null, attempts: 0, score: 0 },
          ],
          solved: 1,
          penalty: 22,
          solveSeconds: 3725,
        }),
      ],
    });
    expect(lines).toEqual([
      'rank,username,A,B,C,solved,penalty,time,first_solves,rejected,run_time_ms,memory_kb',
      '1,alice,2/2,3/--,,1,22,1:02:05,0,0,0,0',
    ]);
  });

  it('writes IOI cells as scores, with a score column and no penalty', async () => {
    const { lines } = await csvFor({
      style: ContestStyle.IOI,
      problems: [{ tag: 'A' }],
      rows: [row({ cells: [{ accepted: false, solvedSeconds: null, attempts: 1, score: 40 }], score: 40 })],
    });
    expect(lines).toEqual([
      'rank,username,A,score,time,first_solves,rejected,run_time_ms,memory_kb',
      '1,alice,40,40,0:00:00,0,0,0,0',
    ]);
  });

  it.each([
    ['a formula', '=HYPERLINK("x")', `"'=HYPERLINK(""x"")"`],
    ['a leading minus', '-1', "'-1"],
    ['a comma', 'a,b', '"a,b"'],
  ])('defuses usernames with %s', async (_, username, field) => {
    const { lines } = await csvFor({
      style: ContestStyle.IOI,
      problems: [],
      rows: [row({ user: { id: 1, username } })],
    });
    // The row starts with the rank and the username, whatever columns follow.
    const start = `1,${field},`;
    expect(lines[1]?.slice(0, start.length)).toBe(start);
  });

  it('downloads as UTF-8 that spreadsheets recognise, named after the contest', async () => {
    const { response, bytes } = await csvFor({ style: ContestStyle.ICPC, problems: [], rows: [] });
    expect({
      bom: [...bytes.slice(0, 3)],
      type: response.headers.get('Content-Type'),
      disposition: response.headers.get('Content-Disposition'),
    }).toEqual({
      bom: [0xef, 0xbb, 0xbf],
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="contest-4-scoreboard.csv"',
    });
  });
});
