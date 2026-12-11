import { execFileSync } from 'node:child_process';
import { mkdtempSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Change } from './changes.ts';
import { budget, collectChanges, isExcluded } from './changes.ts';

const change = (path: string, patch: string): Change => ({
  path,
  status: 'M',
  added: 1,
  removed: 1,
  patch,
});

describe('isExcluded', () => {
  it.each(['pnpm-lock.yaml', 'docs/x.md', 'apps/web/app/a.test.tsx', 'judge/internal/x_test.go'])(
    'excludes %s',
    (path) => {
      expect(isExcluded(path)).toBe(true);
    },
  );

  it('keeps an ordinary source file', () => {
    expect(isExcluded('apps/web/app/a.tsx')).toBe(false);
  });
});

describe('budget', () => {
  it('cuts one patch to the per-file budget and marks the cut', () => {
    const [budgeted] = budget([change('a.ts', 'x'.repeat(20_000))]);

    expect(budgeted?.patch).toHaveLength(12_000);
    expect(budgeted?.patch?.endsWith('\n[… patch cut]')).toBe(true);
  });

  it('leaves a patch that was already omitted omitted', () => {
    expect(budget([{ path: 'a.ts', status: 'M', added: 1, removed: 1, patch: null }])[0]?.patch).toBeNull();
  });

  it('keeps the total within the budget by dropping patches from the largest down', () => {
    const changes = Array.from({ length: 10 }, (_, index) => change(`a${index}.ts`, 'x'.repeat(20_000)));

    const underPerFile = budget(changes);
    expect(underPerFile.reduce((total, item) => total + (item.patch?.length ?? 0), 0)).toBeLessThanOrEqual(150_000);

    const dropped = budget(changes, { perFile: 12_000, total: 25_000 });
    const kept = dropped.filter((item) => item.patch !== null);
    const removed = dropped.filter((item) => item.patch === null);

    expect(kept).toHaveLength(2);
    expect(removed).toHaveLength(8);
    expect(removed[0]).toMatchObject({ path: expect.any(String), added: 1, removed: 1, patch: null });
  });
});

describe('collectChanges', () => {
  it('reports a modified file with its counts and patch, and leaves docs out', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'docs-sync-changes-'));
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });

    git('init', '-q');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    writeFileSync(join(cwd, 'a.txt'), 'one\n');
    writeFileSync(join(cwd, 'docs.md'), 'docs\n');
    git('add', '.');
    git('commit', '-q', '-m', 'first');

    writeFileSync(join(cwd, 'a.txt'), 'one\ntwo\n');
    git('add', '.');
    git('commit', '-q', '-m', 'second');

    const changes = await collectChanges(cwd, 'HEAD~1', 'HEAD');

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ path: 'a.txt', status: 'M', added: 1, removed: 0 });
    expect(changes[0]?.patch).toContain('+two');
  });
});

describe('collectChanges with several statuses', () => {
  it('reports additions, modifications and deletions', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'docs-sync-statuses-'));
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });

    git('init', '-q');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    writeFileSync(join(cwd, 'gone.ts'), 'gone\n');
    writeFileSync(join(cwd, 'kept.ts'), 'one\n');
    git('add', '.');
    git('commit', '-q', '-m', 'first');

    unlinkSync(join(cwd, 'gone.ts'));
    writeFileSync(join(cwd, 'kept.ts'), 'one\ntwo\n');
    writeFileSync(join(cwd, 'added.ts'), 'added\n');
    git('add', '.');
    git('commit', '-q', '-m', 'second');

    const changes = await collectChanges(cwd, 'HEAD~1', 'HEAD');
    const statuses = Object.fromEntries(changes.map((item) => [item.path, item.status]));

    expect(statuses).toEqual({ 'added.ts': 'A', 'gone.ts': 'D', 'kept.ts': 'M' });
  });
});
