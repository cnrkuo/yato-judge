import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { main } from './main.ts';
import type { complete } from './openrouter.ts';
import { Review } from './phases.ts';
import type { run } from './run.ts';

function makeRepo(): string {
  const cwd = mkdtempSync(join(tmpdir(), 'docs-sync-main-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(join(cwd, 'file.txt'), 'one\n');
  git('add', '.');
  git('commit', '-q', '-m', 'first');
  return cwd;
}

describe('main', () => {
  it('requires the OpenRouter key', async () => {
    await expect(main({}, [], makeRepo())).rejects.toThrow('OPENROUTER_API_KEY');
  });

  it('prints the triage and writes nothing on a dry run', async () => {
    const cwd = makeRepo();
    const fakeRun = (async () => ({ changedFiles: [], report: '## Pages\n\n- docs/a.md' })) as typeof run;
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...args) => void logs.push(args.join(' ')));

    try {
      await main({ OPENROUTER_API_KEY: 'secret' }, ['--dry-run'], cwd, { run: fakeRun });
    } finally {
      spy.mockRestore();
    }

    expect(logs.join('\n')).toContain('## Pages');
    expect(existsSync(join(cwd, 'docs-sync-report.md'))).toBe(false);
  });

  it('writes the report and passes the configured model to the client', async () => {
    const cwd = makeRepo();
    const configs: unknown[] = [];
    const fakeComplete = (async (config: unknown) => {
      configs.push(config);
      return { approved: true, problems: [] };
    }) as unknown as typeof complete;
    const fakeRun = (async (options: Parameters<typeof run>[0]) => {
      await options.ask({ system: 's', user: 'u', schemaName: 'Review', schema: Review });
      return { changedFiles: ['docs/a.md'], report: 'Synced a..b.\n' };
    }) as typeof run;

    await main(
      {
        OPENROUTER_API_KEY: 'secret',
        DOCS_SYNC_MODEL: 'custom/model',
        DOCS_SYNC_FALLBACKS: 'fallback/one, fallback/two',
        DOCS_SYNC_REPORT: 'report.md',
      },
      [],
      cwd,
      { run: fakeRun, complete: fakeComplete },
    );

    expect(configs[0]).toEqual({
      model: 'custom/model',
      fallbacks: ['fallback/one', 'fallback/two'],
      apiKey: 'secret',
    });
    expect(readFileSync(join(cwd, 'report.md'), 'utf8')).toBe('Synced a..b.\n');
  });

  it('runs from the repository root when started in a subdirectory', async () => {
    const root = makeRepo();
    const sub = join(root, 'packages', 'docs-sync');
    mkdirSync(sub, { recursive: true });
    let seen = '';
    const fakeRun = (async (options: Parameters<typeof run>[0]) => {
      seen = options.cwd;
      return { changedFiles: [], report: 'r\n' };
    }) as typeof run;
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await main({ OPENROUTER_API_KEY: 'secret' }, [], sub, { run: fakeRun });
    } finally {
      spy.mockRestore();
    }

    expect(seen).toBe(realpathSync(root));
    expect(existsSync(join(root, 'docs-sync-report.md'))).toBe(true);
  });
});
