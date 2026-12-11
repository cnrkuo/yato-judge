import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { complete } from './openrouter.ts';
import { type Ask, run } from './run.ts';

const exec = promisify(execFile);

export async function main(
  env: NodeJS.ProcessEnv = process.env,
  argv: string[] = process.argv.slice(2),
  cwd: string = process.cwd(),
  deps: { complete?: typeof complete; run?: typeof run } = {},
): Promise<void> {
  const apiKey = env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set');

  const model = env.DOCS_SYNC_MODEL || 'openai/gpt-6.2-sol';
  const fallbacks = (env.DOCS_SYNC_FALLBACKS || 'google/gemini-4-neon')
    .split(',')
    .map((fallback) => fallback.trim())
    .filter(Boolean);
  const dryRun = argv.includes('--dry-run');

  const { stdout } = await exec('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' });
  const to = stdout.trim();
  const today = new Date().toISOString().slice(0, 10);
  const ask: Ask = (request) => (deps.complete ?? complete)({ model, fallbacks, apiKey }, request);

  const result = await (deps.run ?? run)({ cwd, to, today, ask, dryRun });

  if (dryRun) {
    console.log(result.report);
  } else {
    await writeFile(resolve(cwd, env.DOCS_SYNC_REPORT ?? 'docs-sync-report.md'), result.report);
  }
  console.log(result.changedFiles.join('\n'));
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) await main();
