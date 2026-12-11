import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

export interface Change {
  path: string;
  status: 'A' | 'M' | 'D' | 'R';
  added: number;
  removed: number;
  patch: string | null;
}

/** Changes under these paths are never sent to the model. */
export const EXCLUDED: readonly string[] = [
  'docs/**',
  'plans/**',
  'pnpm-lock.yaml',
  'apps/api/migrations/meta/**',
  '**/*.test.ts',
  '**/*.test.tsx',
  '**/*_test.go',
];

const EXCLUDED_PATTERNS = [
  /^docs\//,
  /^plans\//,
  /^pnpm-lock\.yaml$/,
  /^apps\/api\/migrations\/meta\//,
  /\.test\.ts$/,
  /\.test\.tsx$/,
  /_test\.go$/,
];

export function isExcluded(path: string): boolean {
  return EXCLUDED_PATTERNS.some((pattern) => pattern.test(path));
}

const CUT_MARK = '\n[… patch cut]';

/** Trims patches to the per-file budget, then drops patches (keeping name and counts) from the largest down until the total fits. */
export function budget(changes: Change[], limits = { perFile: 12_000, total: 150_000 }): Change[] {
  const trimmed = changes.map((change) => {
    if (change.patch === null || change.patch.length <= limits.perFile) return change;
    const kept = change.patch.slice(0, limits.perFile - CUT_MARK.length);
    return { ...change, patch: kept + CUT_MARK };
  });

  let total = trimmed.reduce((sum, change) => sum + (change.patch?.length ?? 0), 0);
  const dropped = new Set<number>();
  const bySize = trimmed
    .map((change, index) => ({ index, size: change.patch?.length ?? 0 }))
    .filter(({ size }) => size > 0)
    .sort((a, b) => b.size - a.size || a.index - b.index);

  for (const { index, size } of bySize) {
    if (total <= limits.total) break;
    total -= size;
    dropped.add(index);
  }

  return trimmed.map((change, index) => (dropped.has(index) ? { ...change, patch: null } : change));
}

const GIT_OPTIONS = { cwd: '', maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' as const };

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await exec('git', args, { ...GIT_OPTIONS, cwd });
  return stdout;
}

interface NamedChange {
  path: string;
  status: Change['status'];
}

function parseNameStatus(output: string): NamedChange[] {
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [rawStatus = '', ...paths] = line.split('\t');
      const code = rawStatus.charAt(0);
      const status: Change['status'] = code === 'A' || code === 'D' || code === 'R' ? code : code === 'C' ? 'A' : 'M';
      return { path: paths.at(-1) ?? '', status };
    });
}

function parseNumstat(output: string): { added: number; removed: number }[] {
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [added = '0', removed = '0'] = line.split('\t');
      return { added: Number.parseInt(added, 10) || 0, removed: Number.parseInt(removed, 10) || 0 };
    });
}

function parsePatches(output: string): Map<string, string> {
  const patches = new Map<string, string>();
  for (const section of output.split(/^(?=diff --git )/m)) {
    if (!section.startsWith('diff --git ')) continue;
    const header = section.slice(0, section.indexOf('\n'));
    const match = /^diff --git a\/.+ b\/(.+)$/.exec(header);
    if (match?.[1]) patches.set(match[1], section);
  }
  return patches;
}

/** `git diff --numstat` and `--name-status` and `-U5` between the two commits, run with `execFile` in `cwd`; excluded paths dropped. */
export async function collectChanges(cwd: string, from: string, to: string): Promise<Change[]> {
  const range = [`${from}..${to}`];
  const [nameStatus, numstat, patches] = await Promise.all([
    git(cwd, ['diff', '--name-status', '-M', ...range]),
    git(cwd, ['diff', '--numstat', '-M', ...range]),
    git(cwd, ['diff', '-U5', '-M', ...range]),
  ]);

  const names = parseNameStatus(nameStatus);
  const counts = parseNumstat(numstat);
  const byPath = parsePatches(patches);

  return names
    .map((entry, index) => ({
      ...entry,
      added: counts[index]?.added ?? 0,
      removed: counts[index]?.removed ?? 0,
      patch: byPath.get(entry.path) ?? null,
    }))
    .filter((change) => !isExcluded(change.path));
}
