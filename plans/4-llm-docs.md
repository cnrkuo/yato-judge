# LLM Docs Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A GitHub workflow reads the code changes since the docs were last synced, has an LLM (through OpenRouter) revise or add the affected pages in `docs/`, and opens a pull request with the result. It never pushes to `master`.

**Architecture:**
- A private workspace package, `@yato/docs-sync`, runs a fixed process of three LLM phases, each with its own prompt and a JSON reply checked by ArkType:
  1. **Triage:** which pages the changes affect, and why.
  2. **Revise:** minimal find/replace edits per page, or the full text of a new page.
  3. **Review:** each revised page is checked against the changes; one retry, then the page is dropped.
- The process works from the documentation plan the docs were written with: `docs/overall-structure.md` (audiences, pages, what each covers) and `docs/.scaffold-docs.yml` (`last_synced_sha`, audience).
- The workflow commits the result to the `docs-sync` branch with `peter-evans/create-pull-request`. It opens one pull request, or updates the one already open.

**Tech Stack:**
- Node 26, which runs `.ts` directly by stripping types;
- TypeScript, ArkType 2 (`toJsonSchema`), `yaml` 2.9.1 and Vitest;
- the OpenRouter Chat Completions API (`POST https://openrouter.ai/api/v1/chat/completions`, structured outputs);
- GitHub Actions with `peter-evans/create-pull-request@v8`.

**Spec:** the owner's roadmap item "process-oriented automatic documentation generation/revisions by LLM (via OpenRouter APIs)". Decisions:
- **"Process-oriented"** means a fixed sequence of phases with checks between them, following the documentation plan already in `docs/`. It is not one free-form prompt.
- **Runs** weekly (Monday 03:17 UTC) and on demand (`workflow_dispatch`), not on every push, to bound cost. A run with nothing to document opens nothing.
- **Model:** `openai/gpt-6.2-sol`, with `google/gemini-4-neon` as fallback, the pair `pr-agent.yaml` uses. Repository variables `DOCS_SYNC_MODEL` and `DOCS_SYNC_FALLBACKS` (comma-separated) override them. The key is the existing `OPENROUTER_API_KEY` secret.
- **LLM reply shapes are this tool's own,** so their ArkType schemas live in `packages/docs-sync`, not in `@yato/contract`, which holds shapes the apps share.

## Global Constraints

- **The tool writes only files matching `^docs/[a-z0-9-]+(/[a-z0-9-]+)*\.md$`, plus `docs/.scaffold-docs.yml`.** It refuses any other path, including any with `..`. The workflow's `add-paths: docs/**` is a second guard.
- It never pushes to `master`. The workflow's only push is to the `docs-sync` branch.
- Changes under these paths are never sent to the model:
  - `docs/**`, `plans/**`, `pnpm-lock.yaml`
  - `apps/api/migrations/meta/**`
  - `**/*.test.ts`, `**/*.test.tsx`, `**/*_test.go`
- Budgets: at most 12,000 characters of patch per file and 150,000 in total. Past them, a file is sent as its name and its `+`/`-` line counts only.
- Edits are `{ find, replace }` pairs. An edit applies only when `find` occurs exactly once in the page; otherwise it's rejected and listed in the report.
- The tool's tests never call the network. `fetch` and the model call are injected.
- Biome lints the new package (it's under `packages/`). Add `packages/docs-sync/src/**/*.ts` to the coverage `include` in `vitest.config.ts`. The thresholds there are never lowered, so the package's tests must keep the total above them.

## Review Focus

- **The model replies with text that isn't the requested JSON.** The tool asks once more, saying why. Then the run fails, and no file is written. (Task 2 test.)
- **An edit's `find` text isn't in the page, or appears twice.** That edit is skipped and listed in the pull request body, and the page's other edits still apply. (Task 1 test.)
- **The model names a path outside `docs/`,** such as `../.github/workflows/ci.yaml`, `SECURITY.md` or `docs/../x.md`. It's refused and reported, and nothing is written there. (Task 3 test.)
- **`last_synced_sha` isn't in the checked-out history,** after a force-push or in a shallow clone. The run fails with `last_synced_sha <sha> is not an ancestor of HEAD; check out with fetch-depth: 0 or reset it in docs/.scaffold-docs.yml`. (Task 3 test.)
- **A large change, such as a dependency bump with a 40,000-line lockfile diff.** The lockfile isn't sent, and the budgets hold. (Task 1 test.)

---

### Task 1: The package, its state file, changes and edits

**Files:**
- Create: `packages/docs-sync/package.json`
  - `"name": "@yato/docs-sync"`, `"private": true`, `"type": "module"`;
  - scripts `start: node src/main.ts`, `typecheck: tsc -p tsconfig.json --noEmit`, `test: vitest run`;
  - dependencies `arktype` (same range as `@yato/contract`) and `yaml: 2.9.1`;
  - devDependencies `typescript` and `vitest` (same ranges as `@yato/contract`).
- Create: `packages/docs-sync/tsconfig.json`, extending `../../tsconfig.base.json`, with `"noEmit": true` and `"allowImportingTsExtensions": true` (imports use `.ts` extensions so Node can run them)
- Create: `packages/docs-sync/src/state.ts`, `src/changes.ts`, `src/edits.ts`, with `*.test.ts` beside each
- Modify: `vitest.config.ts` (coverage `include`)

**Interfaces:**
- Produces:

```ts
// state.ts
export interface SyncState { lastSyncedSha: string; lastSyncedDate: string; audience: { primary: string; secondary: string[] } }
export function readState(yamlText: string): SyncState;
/** The same document with only `last_synced_sha` and `last_synced_date` changed; comments and order are kept. */
export function writeState(yamlText: string, sha: string, date: string): string;

// changes.ts
export interface Change { path: string; status: 'A' | 'M' | 'D' | 'R'; added: number; removed: number; patch: string | null }
export const EXCLUDED: readonly string[]; // the globs in Global Constraints
export function isExcluded(path: string): boolean;
/** Trims patches to the per-file budget, then drops patches (keeping name and counts) from the largest down until the total fits. */
export function budget(changes: Change[], limits?: { perFile: number; total: number }): Change[];
/** `git diff --numstat` and `--name-status` and `-U5` between the two commits, run with `execFile` in `cwd`; excluded paths dropped. */
export function collectChanges(cwd: string, from: string, to: string): Promise<Change[]>;

// edits.ts
export interface Edit { find: string; replace: string }
export function applyEdits(text: string, edits: readonly Edit[]): { text: string; rejected: { edit: Edit; reason: 'missing' | 'ambiguous' }[] };
```

- [ ] **Step 1: Write the failing tests:**
  - **`readState`** of the current `docs/.scaffold-docs.yml` text (inline it in the test) gives `lastSyncedSha: '3df430b4e699f4e7e134715859605a43eb8e511b'` and `audience.secondary.length === 1`.
  - **`writeState(text, 'abc', '2027-01-04')`:** read back, the result has those two values, and every other line is unchanged.
  - **`isExcluded`:**
    - `'pnpm-lock.yaml'`, `'docs/x.md'`, `'apps/web/app/a.test.tsx'` and `'judge/internal/x_test.go'` are excluded;
    - `'apps/web/app/a.tsx'` isn't.
  - **`budget`:**
    - a 20,000-character patch is cut to 12,000 characters, ending with `\n[… patch cut]`;
    - ten 20,000-character patches total at most 150,000, and the dropped ones keep `path`, `added` and `removed`, with `patch: null`.
  - **`applyEdits('a b a', [...])`:**
    - `{ find: 'a', replace: 'x' }` is rejected as `ambiguous`;
    - `{ find: 'b', replace: 'y' }` applies, giving `'a y a'`;
    - `{ find: 'z', replace: '' }` is rejected as `missing`.
  - **`collectChanges`:**
    - in a temporary git repository with two commits (made with `execFileSync('git', …)` in the test), it reports one `M` change with its counts and patch;
    - a change to `docs/a.md` is left out.
- [ ] **Step 2:** Run `pnpm install && pnpm --filter @yato/docs-sync test`. Expected: FAIL, because the modules don't exist.
- [ ] **Step 3:** Implement.
  - Edits apply in order, each to the result of the previous one.
  - Use no glob library: the exclusions are a fixed list, so write each as a regular expression.
  - Add `"erasableSyntaxOnly": true` to the tsconfig, so code Node can't run as-is fails typecheck.
- [ ] **Step 4:** Run `pnpm --filter @yato/docs-sync test && pnpm --filter @yato/docs-sync typecheck && pnpm lint`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(docs-sync): state, changes and edits`.

### Task 2: The OpenRouter client

**Files:**
- Create: `packages/docs-sync/src/openrouter.ts`. Test: `src/openrouter.test.ts`

**Interfaces:**
- Produces:

```ts
export interface ModelConfig { model: string; fallbacks: string[]; apiKey: string; baseUrl?: string }
export class ModelError extends Error {}
/**
 * One chat completion whose reply must match `schema`.
 * Retries 429 and 5xx answers twice, after 2 s and 8 s (`sleep` injectable for tests).
 * Asks once more when the reply is not valid JSON or does not match the schema, quoting ArkType's summary.
 */
export function complete<T>(
  config: ModelConfig,
  request: { system: string; user: string; schemaName: string; schema: Type<T> },
  deps?: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> },
): Promise<T>;
```

The request body:

```json
{
  "model": "<model>",
  "models": ["<model>", "<fallback>", "..."],
  "messages": [{ "role": "system", "content": "<system>" }, { "role": "user", "content": "<user>" }],
  "response_format": { "type": "json_schema", "json_schema": { "name": "<schemaName>", "strict": false, "schema": "<schema.toJsonSchema()>" } },
  "provider": { "require_parameters": true },
  "temperature": 0.2
}
```

It sends the header `Authorization: Bearer <apiKey>` to `${baseUrl ?? 'https://openrouter.ai/api/v1'}/chat/completions`. It reads `choices[0].message.content`.

- [ ] **Step 1: Write the failing tests,** with a fake `fetch` that records requests and replays answers, and `sleep` resolving at once:
  - A valid reply returns the parsed object. The request has the body above, with `models[0] === model`, and the authorization header.
  - **A 429 and then a 200:** it resolves. `sleep` was called with 2000.
  - **Three 503 replies:** it rejects with `ModelError`, after `sleep` was called with 2000 and then 8000.
  - **Invalid JSON, then a valid reply:** it resolves. The second request's last message has role `user` and starts with `Your reply was not valid`.
  - **Two replies that fail the schema:** it rejects with `ModelError`.
- [ ] **Step 2:** Run `pnpm --filter @yato/docs-sync test`. Expected: FAIL.
- [ ] **Step 3:** Implement. The retry message is: `Your reply was not valid: <reason>. Reply again with only the JSON object.` Before it goes the model's previous reply, as an `assistant` message.
- [ ] **Step 4:** Rerun the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(docs-sync): OpenRouter client with structured replies`.

### Task 3: The phases and the run

**Files:**
- Create: `packages/docs-sync/src/phases.ts`, `src/run.ts`, `src/main.ts`. Test: `src/phases.test.ts`, `src/run.test.ts`
- Create: `packages/docs-sync/prompts/process.md`, the shared system prompt, covering:
  - who the readers are: insert the audience from the state file;
  - the documentation plan: insert `docs/overall-structure.md`;
  - the rules:
    - keep each page's voice and headings;
    - change only what the changes make wrong or missing;
    - quote UI labels, commands, environment variables and file names exactly as they appear in the changes;
    - never invent options;
    - write for the page's audience;
    - teachers get no code internals.
- Create: `packages/docs-sync/prompts/triage.md`, `revise.md`, `review.md`: one paragraph each on the phase's task and its reply shape.

**Interfaces:**
- Consumes: Task 1 (`SyncState`, `Change`, `budget`, `applyEdits`, `collectChanges`, `readState`, `writeState`) and Task 2 (`complete`, `ModelConfig`).
- Produces:

```ts
// phases.ts — reply schemas (ArkType) and their types
export const Triage = type({ pages: type({ path: 'string', reason: 'string', 'new?': 'boolean' }).array() });
export const Revision = type({ 'edits?': type({ find: 'string', replace: 'string' }).array(), 'content?': 'string', summary: 'string' });
export const Review = type({ approved: 'boolean', problems: 'string[]' });
export const DOC_PATH: RegExp; // ^docs/[a-z0-9-]+(/[a-z0-9-]+)*\.md$
export function isDocPath(path: string): boolean;

// run.ts
export type Ask = <T>(request: { system: string; user: string; schemaName: string; schema: Type<T> }) => Promise<T>;
export interface RunResult { changedFiles: string[]; report: string }
/** Triage, then per page: revise, apply, review; a rejected page gets one retry with the review's problems, then is restored. Writes the state file last. */
export function run(options: { cwd: string; to: string; today: string; ask: Ask }): Promise<RunResult>;
```

`main.ts`:
- reads `OPENROUTER_API_KEY`, `DOCS_SYNC_MODEL` and `DOCS_SYNC_FALLBACKS`;
- resolves `to` with `git rev-parse HEAD`;
- calls `run` with `ask` bound to `complete`;
- writes `report` to the path in `DOCS_SYNC_REPORT` (default `docs-sync-report.md` in the working directory);
- prints `changedFiles`;
- with `--dry-run`, it prints the triage and writes nothing.

- [ ] **Step 1: Write the failing tests** in `run.test.ts`. Each one uses a temporary git repository containing `docs/.scaffold-docs.yml`, `docs/overall-structure.md`, `docs/a.md` and one source commit after `last_synced_sha`, and a scripted `ask` that returns canned replies by `schemaName`.
  - **Happy path:**
    - triage names `docs/a.md`, revision edits it, review approves;
    - `docs/a.md` is changed, the state file's sha is the new HEAD, and `report` lists the page with its reason and summary.
  - **New page:** triage names `docs/diving-deeper/new-topic.md` with `new: true`, and the revision has `content`. The file is created.
  - **Rejected twice:** review rejects both times. `docs/a.md` is unchanged, and `report` contains the review's problems under "Dropped".
  - **Paths outside `docs/`:** triage names `../x.md`, `SECURITY.md` and `docs/../x.md`. None is written, and `report` lists each under "Refused paths".
  - **No changes since the last sync:** if HEAD equals `last_synced_sha`, `run` makes no `ask` call and returns `changedFiles: []`. Likewise when every change is excluded.
  - **Unknown `last_synced_sha`:** `run` rejects with the message from Review Focus.
  - **Rejected edits:** an edit whose `find` is missing appears under "Edits not applied", and the page's other edits still apply.
- [ ] **Step 2:** Run `pnpm --filter @yato/docs-sync test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Check that the sha is an ancestor with `git merge-base --is-ancestor <sha> HEAD`.
  - **Triage's user message:**
    - the budgeted changes, each as `## <path> (<status>, +<added> -<removed>)` followed by its patch in a fenced `diff` block;
    - the list of existing `docs/**/*.md` paths.
  - **Revise's user message:**
    - the page's current text, or "(new page)";
    - triage's reason;
    - the budgeted changes.
  - **Review's user message:**
    - the unified diff of the page, before → after;
    - the budgeted changes;
    - the question "Is every added or changed statement supported by the changes or by the page as it was?"
  - **Report sections**, in this order:
    - `## Pages`: path, reason and summary for each;
    - `## Dropped`;
    - `## Edits not applied`;
    - `## Refused paths`;
    - a final line: `Synced <from>..<to>.`
- [ ] **Step 4:** Rerun the tests, then `pnpm --filter @yato/docs-sync typecheck && pnpm lint`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(docs-sync): triage, revise and review phases`.

### Task 4: The workflow and its documentation

**Files:**
- Create: `.github/workflows/docs-sync.yaml`
- Create: `packages/docs-sync/README.md`
- Modify: `AGENTS.md`, adding a layout line for `packages/docs-sync` and a "Docs sync" note under Conventions. `CLAUDE.md` mirrors `AGENTS.md`; make the same edit there.

**Interfaces:**
- Consumes: `pnpm --filter @yato/docs-sync start` (Task 3).

- [ ] **Step 1:** Write the workflow:

```yaml
name: Docs sync
on:
  schedule:
    - cron: '17 3 * * 1'
  workflow_dispatch:
concurrency:
  group: docs-sync
  cancel-in-progress: false
jobs:
  sync:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    permissions:
      contents: write
      pull-requests: write
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: pnpm/action-setup@v6
      - run: pnpm i --frozen-lockfile
      - run: pnpm --filter @yato/docs-sync start
        env:
          OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
          DOCS_SYNC_MODEL: ${{ vars.DOCS_SYNC_MODEL || 'openai/gpt-6.2-sol' }}
          DOCS_SYNC_FALLBACKS: ${{ vars.DOCS_SYNC_FALLBACKS || 'google/gemini-4-neon' }}
          DOCS_SYNC_REPORT: ${{ runner.temp }}/docs-sync-report.md
      - uses: peter-evans/create-pull-request@v8
        with:
          # A token other than GITHUB_TOKEN lets the pull request start CI.
          token: ${{ secrets.DOCS_SYNC_TOKEN || secrets.GITHUB_TOKEN }}
          branch: docs-sync
          delete-branch: true
          add-paths: docs/**
          commit-message: 'docs: sync with the code'
          title: 'docs: sync with the code'
          body-path: ${{ runner.temp }}/docs-sync-report.md
```

  The action opens no pull request when the run left `docs/` unchanged.
- [ ] **Step 2:** Validate it with `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.7 .github/workflows/docs-sync.yaml`. Expected: no output.
- [ ] **Step 3:** Write the README. It covers:
  - what the tool does, and the three phases;
  - how to run it locally (`OPENROUTER_API_KEY=… pnpm --filter @yato/docs-sync start -- --dry-run`);
  - the repository variables and secrets, including the optional `DOCS_SYNC_TOKEN` and why: a pull request opened with `GITHUB_TOKEN` doesn't start CI;
  - the repository setting "Allow GitHub Actions to create and approve pull requests", which must be on;
  - how to reset `last_synced_sha`.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test:coverage`. Expected: all pass, with the thresholds held.
- [ ] **Step 5:** Commit `ci: weekly docs sync through OpenRouter`.
