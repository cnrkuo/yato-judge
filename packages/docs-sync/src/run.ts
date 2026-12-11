import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { promisify } from 'node:util';
import type { Type } from 'arktype';
import { budget, type Change, collectChanges } from './changes.ts';
import { applyEdits } from './edits.ts';
import { isDocPath, Review, type ReviewReply, Revision, type RevisionReply, Triage } from './phases.ts';
import { readState, type SyncState, writeState } from './state.ts';

const exec = promisify(execFile);
const PROMPTS = new URL('../prompts/', import.meta.url);

export type Ask = <T>(request: { system: string; user: string; schemaName: string; schema: Type<T> }) => Promise<T>;

export interface RunOptions {
  cwd: string;
  to: string;
  today: string;
  ask: Ask;
  dryRun?: boolean;
}

export interface RunResult {
  changedFiles: string[];
  report: string;
}

interface PageReport {
  path: string;
  reason: string;
  summary: string;
}

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await exec('git', args, { cwd, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' });
  return stdout;
}

function describeChanges(changes: Change[]): string {
  return changes
    .map((change) => {
      const heading = `## ${change.path} (${change.status}, +${change.added} -${change.removed})`;
      if (change.patch === null) return `${heading}\n\n(patch omitted to stay within the budget)`;
      return `${heading}\n\n\`\`\`diff\n${change.patch.trimEnd()}\n\`\`\``;
    })
    .join('\n\n');
}

async function docsPages(cwd: string): Promise<string[]> {
  const entries = await readdir(join(cwd, 'docs'), { recursive: true });
  return entries
    .map((entry) => `docs/${entry.split(sep).join('/')}`)
    .filter(isDocPath)
    .sort();
}

function audienceText(state: SyncState): string {
  const secondary = state.audience.secondary.map((audience) => `- ${audience}`);
  return [`Primary: ${state.audience.primary}`, ...(secondary.length > 0 ? ['Secondary:', ...secondary] : [])].join(
    '\n',
  );
}

function unifiedDiff(before: string, after: string, path: string): string {
  if (before === after) return '';
  const oldLines = before.split('\n');
  const newLines = after.split('\n');

  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start++;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }

  const context = 3;
  const from = Math.max(0, start - context);
  const commonBefore = oldLines.slice(from, start);
  const removed = oldLines.slice(start, oldEnd);
  const added = newLines.slice(start, newEnd);
  const commonAfter = oldLines.slice(oldEnd, Math.min(oldLines.length, oldEnd + context));

  return [
    `--- ${path}`,
    `+++ ${path}`,
    `@@ -${from + 1},${commonBefore.length + removed.length + commonAfter.length} +${from + 1},${commonBefore.length + added.length + commonAfter.length} @@`,
    ...commonBefore.map((line) => ` ${line}`),
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
    ...commonAfter.map((line) => ` ${line}`),
  ].join('\n');
}

/** Triage, then per page: revise, apply, review; a rejected page gets one retry with the review's problems, then is dropped. */
export async function run(options: RunOptions): Promise<RunResult> {
  const { cwd, to, today, ask } = options;
  const statePath = join(cwd, 'docs', '.scaffold-docs.yml');
  const stateYaml = await readFile(statePath, 'utf8');
  const state = readState(stateYaml);
  const from = state.lastSyncedSha;

  try {
    await git(cwd, ['merge-base', '--is-ancestor', from, 'HEAD']);
  } catch {
    throw new Error(
      `last_synced_sha ${from} is not an ancestor of HEAD; check out with fetch-depth: 0 or reset it in docs/.scaffold-docs.yml`,
    );
  }

  if (from === to) return { changedFiles: [], report: `Synced ${from}..${to}.\n` };

  const changes = budget(await collectChanges(cwd, from, to));
  if (changes.length === 0) return { changedFiles: [], report: `No changes to document in ${from}..${to}.\n` };

  const [planText, processTemplate, triagePrompt, revisePrompt, reviewPrompt, pages] = await Promise.all([
    readFile(join(cwd, 'docs', 'overall-structure.md'), 'utf8'),
    readFile(new URL('process.md', PROMPTS), 'utf8'),
    readFile(new URL('triage.md', PROMPTS), 'utf8'),
    readFile(new URL('revise.md', PROMPTS), 'utf8'),
    readFile(new URL('review.md', PROMPTS), 'utf8'),
    docsPages(cwd),
  ]);

  const base = processTemplate.replace('{{audience}}', () => audienceText(state)).replace('{{plan}}', () => planText);
  const system = (phase: string) => `${base}\n\n${phase}`;

  const triage = await ask({
    system: system(triagePrompt),
    user: [describeChanges(changes), '## Existing pages', ...pages.map((page) => `- ${page}`)].join('\n\n'),
    schemaName: 'Triage',
    schema: Triage,
  });
  const refused = triage.pages.filter((page) => !isDocPath(page.path));

  if (options.dryRun) {
    return {
      changedFiles: [],
      report: [
        '## Pages',
        ...triage.pages.map((page) => `- ${page.path} — ${page.reason}`),
        '',
        '## Refused paths',
        ...refused.map((page) => `- ${page.path}`),
        '',
        `Synced ${from}..${to}.`,
      ].join('\n'),
    };
  }

  const changedFiles: string[] = [];
  const accepted: PageReport[] = [];
  const dropped: { path: string; problems: string[] }[] = [];
  const rejectedEdits: { path: string; find: string; reason: string }[] = [];

  for (const page of triage.pages) {
    if (!isDocPath(page.path)) continue;

    const file = join(cwd, page.path);
    const existed = existsSync(file);
    const before = existed ? await readFile(file, 'utf8') : '';
    const isNew = page.new || !existed;

    const reviseUser = (problems: string[] | null) =>
      [
        `## Page\n${page.path}`,
        `## Current text\n${isNew ? '(new page)' : `\`\`\`markdown\n${before}\`\`\``}`,
        `## Why this page\n${page.reason}`,
        `## Changes\n${describeChanges(changes)}`,
        ...(problems === null ? [] : [`## Problems found\n${problems.map((problem) => `- ${problem}`).join('\n')}`]),
      ].join('\n\n');

    let problems: string[] | null = null;
    let summary = '';

    for (let attempt = 0; attempt < 2; attempt++) {
      const revision: RevisionReply = await ask({
        system: system(revisePrompt),
        user: reviseUser(problems),
        schemaName: 'Revision',
        schema: Revision,
      });
      summary = revision.summary;

      const edits = revision.edits ?? [];
      const applied = applyEdits(before, edits);
      const candidate: string = revision.content ?? applied.text;

      const review: ReviewReply = await ask({
        system: system(reviewPrompt),
        user: [
          `## Page diff\n\`\`\`diff\n${unifiedDiff(before, candidate, page.path)}\n\`\`\``,
          `## Changes\n${describeChanges(changes)}`,
          'Is every added or changed statement supported by the changes or by the page as it was?',
        ].join('\n\n'),
        schemaName: 'Review',
        schema: Review,
      });

      if (review.approved) {
        if (candidate !== before) {
          await mkdir(dirname(file), { recursive: true });
          await writeFile(file, candidate);
          changedFiles.push(page.path);
        }
        accepted.push({ path: page.path, reason: page.reason, summary });
        rejectedEdits.push(
          ...applied.rejected.map((rejection) => ({
            path: page.path,
            find: rejection.edit.find,
            reason: rejection.reason,
          })),
        );
        break;
      }

      problems = review.problems;
      if (attempt === 1) dropped.push({ path: page.path, problems: review.problems });
    }
  }

  if (accepted.length > 0) {
    await writeFile(statePath, writeState(stateYaml, to, today));
    changedFiles.push('docs/.scaffold-docs.yml');
  }

  const lines = ['## Pages', ...accepted.map((page) => `- \`${page.path}\` — ${page.reason} — ${page.summary}`), ''];
  lines.push('## Dropped', ...dropped.map((page) => `- \`${page.path}\`: ${page.problems.join('; ')}`), '');
  lines.push(
    '## Edits not applied',
    ...rejectedEdits.map((edit) => `- \`${edit.path}\`: ${edit.reason}: \`${edit.find}\``),
    '',
  );
  lines.push('## Refused paths', ...refused.map((page) => `- ${page.path}`), '');
  lines.push(`Synced ${from}..${to}.`);

  return { changedFiles, report: `${lines.join('\n')}\n` };
}
