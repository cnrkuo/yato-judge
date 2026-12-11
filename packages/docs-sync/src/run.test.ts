import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Ask } from './run.ts';
import { run } from './run.ts';
import { readState } from './state.ts';

const git = (cwd: string, ...args: string[]) => String(execFileSync('git', args, { cwd, encoding: 'utf8' })).trim();

const stateText = (sha: string) => `last_synced_sha: ${sha}
last_synced_date: 2026-12-09
audience:
  primary: Teachers.
  secondary:
    - Operators.
`;

function makeRepo({ sourceChange = true } = {}): { cwd: string; initial: string; head: string } {
  const cwd = mkdtempSync(join(tmpdir(), 'docs-sync-run-'));
  git(cwd, 'init', '-q');
  git(cwd, 'config', 'user.email', 'test@example.com');
  git(cwd, 'config', 'user.name', 'Test');
  writeFileSync(join(cwd, 'src.ts'), 'export const value = 1;\n');
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '-m', 'initial');
  const initial = git(cwd, 'rev-parse', 'HEAD');

  mkdirSync(join(cwd, 'docs', 'diving-deeper'), { recursive: true });
  writeFileSync(join(cwd, 'docs', 'overall-structure.md'), '# Plan\n');
  writeFileSync(join(cwd, 'docs', 'a.md'), 'Hello world\n');
  writeFileSync(join(cwd, 'docs', '.scaffold-docs.yml'), stateText(initial));
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '-m', 'docs');

  if (sourceChange) {
    writeFileSync(join(cwd, 'src.ts'), 'export const value = 2;\n');
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-q', '-m', 'change');
  }

  return { cwd, initial, head: git(cwd, 'rev-parse', 'HEAD') };
}

interface AskRequest {
  schemaName: string;
  system: string;
  user: string;
}

function scriptedAsk(replies: Record<string, unknown>): { ask: Ask; requests: AskRequest[] } {
  const requests: AskRequest[] = [];
  const ask = (async (request: AskRequest) => {
    requests.push(request);
    const reply = replies[request.schemaName];
    if (reply === undefined) throw new Error(`unexpected ${request.schemaName} call`);
    return reply;
  }) as unknown as Ask;
  return { ask, requests };
}

describe('run', () => {
  it('revises a page and records the sync point', async () => {
    const { cwd, initial, head } = makeRepo();
    const { ask, requests } = scriptedAsk({
      Triage: { pages: [{ path: 'docs/a.md', reason: 'The value changed.' }] },
      Revision: { edits: [{ find: 'Hello world', replace: 'Hello there' }], summary: 'Updated the greeting.' },
      Review: { approved: true, problems: [] },
    });

    const result = await run({ cwd, to: head, today: '2027-01-04', ask });

    expect(result.changedFiles.sort()).toEqual(['docs/.scaffold-docs.yml', 'docs/a.md']);
    expect(readFileSync(join(cwd, 'docs', 'a.md'), 'utf8')).toBe('Hello there\n');
    expect(readState(readFileSync(join(cwd, 'docs', '.scaffold-docs.yml'), 'utf8'))).toMatchObject({
      lastSyncedSha: head,
      lastSyncedDate: '2027-01-04',
    });

    expect(result.report).toContain('## Pages');
    expect(result.report).toContain('docs/a.md');
    expect(result.report).toContain('The value changed.');
    expect(result.report).toContain('Updated the greeting.');
    expect(result.report.trimEnd().endsWith(`Synced ${initial}..${head}.`)).toBe(true);

    expect(requests[0]?.system).toContain('Teachers.');
    expect(requests[0]?.system).toContain('# Plan');
    const reviewRequest = requests.find((request) => request.schemaName === 'Review');
    expect(reviewRequest?.user).toContain('+Hello there');
    expect(reviewRequest?.user).toContain('Is every added or changed statement supported');
  });

  it('creates a new page from the revision content', async () => {
    const { cwd, head } = makeRepo();
    const { ask } = scriptedAsk({
      Triage: { pages: [{ path: 'docs/diving-deeper/new-topic.md', reason: 'A new feature.', new: true }] },
      Revision: { content: '# New topic\n', summary: 'Added the page.' },
      Review: { approved: true, problems: [] },
    });

    await run({ cwd, to: head, today: '2027-01-04', ask });

    expect(readFileSync(join(cwd, 'docs', 'diving-deeper', 'new-topic.md'), 'utf8')).toBe('# New topic\n');
  });

  it('creates the folder of a new page that starts a new section', async () => {
    const { cwd, head } = makeRepo();
    const { ask } = scriptedAsk({
      Triage: { pages: [{ path: 'docs/new-section/topic.md', reason: 'A new area.', new: true }] },
      Revision: { content: '# Topic\n', summary: 'Added the page.' },
      Review: { approved: true, problems: [] },
    });

    const result = await run({ cwd, to: head, today: '2027-01-04', ask });

    expect(readFileSync(join(cwd, 'docs', 'new-section', 'topic.md'), 'utf8')).toBe('# Topic\n');
    expect(result.changedFiles).toContain('docs/new-section/topic.md');
  });

  it('drops a page rejected twice and lists the problems', async () => {
    const { cwd, head } = makeRepo();
    const { ask, requests } = scriptedAsk({
      Triage: { pages: [{ path: 'docs/a.md', reason: 'The value changed.' }] },
      Revision: { edits: [{ find: 'Hello world', replace: 'Hello there' }], summary: 'Updated the greeting.' },
      Review: { approved: false, problems: ['Unsupported claim.'] },
    });

    const result = await run({ cwd, to: head, today: '2027-01-04', ask });

    expect(readFileSync(join(cwd, 'docs', 'a.md'), 'utf8')).toBe('Hello world\n');
    expect(result.changedFiles).toEqual([]);
    expect(result.report).toContain('## Dropped');
    expect(result.report).toContain('Unsupported claim.');
    expect(requests.filter((request) => request.schemaName === 'Revision')).toHaveLength(2);
    expect(requests.filter((request) => request.schemaName === 'Revision')[1]?.user).toContain('Unsupported claim.');
  });

  it('refuses paths outside docs and lists them', async () => {
    const { cwd, head } = makeRepo();
    const { ask } = scriptedAsk({
      Triage: {
        pages: [
          { path: '../x.md', reason: 'Outside.' },
          { path: 'SECURITY.md', reason: 'Outside.' },
          { path: 'docs/../x.md', reason: 'Outside.' },
        ],
      },
    });

    const result = await run({ cwd, to: head, today: '2027-01-04', ask });

    expect(result.changedFiles).toEqual([]);
    expect(git(cwd, 'status', '--porcelain')).toBe('');
    expect(result.report.indexOf('## Refused paths')).toBeLessThan(result.report.indexOf('../x.md'));
    for (const path of ['../x.md', 'SECURITY.md', 'docs/../x.md']) {
      expect(result.report).toContain(path);
    }
  });

  it('asks nothing when HEAD is already the sync point', async () => {
    const { cwd, head } = makeRepo();
    writeFileSync(join(cwd, 'docs', '.scaffold-docs.yml'), stateText(head));
    const { ask, requests } = scriptedAsk({});

    const result = await run({ cwd, to: head, today: '2027-01-04', ask });

    expect(result.changedFiles).toEqual([]);
    expect(requests).toEqual([]);
  });

  it('asks nothing when every change is excluded', async () => {
    const { cwd, initial, head } = makeRepo({ sourceChange: false });
    const { ask, requests } = scriptedAsk({});

    const result = await run({ cwd, to: head, today: '2027-01-04', ask });

    expect(initial).not.toBe(head);
    expect(result.changedFiles).toEqual([]);
    expect(requests).toEqual([]);
  });

  it('rejects an unknown sync point with the recovery message', async () => {
    const { cwd, head } = makeRepo();
    const unknown = 'deadbeef'.repeat(5);
    writeFileSync(join(cwd, 'docs', '.scaffold-docs.yml'), stateText(unknown));
    const { ask } = scriptedAsk({});

    await expect(run({ cwd, to: head, today: '2027-01-04', ask })).rejects.toThrow(
      `last_synced_sha ${unknown} is not an ancestor of HEAD; check out with fetch-depth: 0 or reset it in docs/.scaffold-docs.yml`,
    );
  });

  it('applies the other edits and lists a rejected one', async () => {
    const { cwd, head } = makeRepo();
    const { ask } = scriptedAsk({
      Triage: { pages: [{ path: 'docs/a.md', reason: 'The value changed.' }] },
      Revision: {
        edits: [
          { find: 'not-here', replace: 'x' },
          { find: 'Hello world', replace: 'Hello there' },
        ],
        summary: 'Updated the greeting.',
      },
      Review: { approved: true, problems: [] },
    });

    const result = await run({ cwd, to: head, today: '2027-01-04', ask });

    expect(readFileSync(join(cwd, 'docs', 'a.md'), 'utf8')).toBe('Hello there\n');
    expect(result.report).toContain('## Edits not applied');
    expect(result.report).toContain('not-here');
  });

  it('prints the triage and writes nothing on a dry run', async () => {
    const { cwd, head } = makeRepo();
    const { ask, requests } = scriptedAsk({
      Triage: { pages: [{ path: 'docs/a.md', reason: 'The value changed.' }] },
    });

    const result = await run({ cwd, to: head, today: '2027-01-04', ask, dryRun: true });

    expect(result.changedFiles).toEqual([]);
    expect(result.report).toContain('docs/a.md');
    expect(result.report).toContain('The value changed.');
    expect(git(cwd, 'status', '--porcelain')).toBe('');
    expect(requests.map((request) => request.schemaName)).toEqual(['Triage']);
  });
});
