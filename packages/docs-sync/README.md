# @yato/docs-sync

A private tool that keeps `docs/` in step with the code. It reads the changes since the docs were last synced, has a model revise or add the affected pages through the OpenRouter Chat Completions API, and leaves the result for the weekly **Docs sync** workflow to open as a pull request.

## How it works

The process is three phases with checks between them, not one free-form prompt:

1. **Triage** — names the pages the changes affect, and why. Paths outside `docs/` are refused.
2. **Revise** — for each page, returns `{ find, replace }` edits or the full text of a new page. An edit applies only when its `find` occurs exactly once; the others are reported.
3. **Review** — checks the revised page against the changes and the page as it was. A rejected page gets one retry with the review's problems, then is dropped.

The documentation plan comes from `docs/overall-structure.md`, and the sync point and audience from `docs/.scaffold-docs.yml` (`last_synced_sha`, `last_synced_date`, `audience`). The tool writes only `docs/**/*.md` matching `^docs/[a-z0-9-]+(/[a-z0-9-]+)*\.md$` and `docs/.scaffold-docs.yml`.

Changes under `docs/`, `plans/`, `pnpm-lock.yaml`, `apps/api/migrations/meta/`, and every `*.test.ts`, `*.test.tsx` and `*_test.go` are never sent to the model. Patches are capped at 12,000 characters per file and 150,000 in total; past that, a file is sent as its name and line counts only.

## Running it locally

Node 26 runs the TypeScript directly.

```sh
OPENROUTER_API_KEY=… pnpm --filter @yato/docs-sync start -- --dry-run
```

The dry run prints the triage and writes nothing. Without `--dry-run`, the run writes the affected pages, updates the state file, and writes its report to `DOCS_SYNC_REPORT` (default `docs-sync-report.md`), then prints the changed files. Check out with full history (`fetch-depth: 0`) or the state file's sha may not be reachable.

Tests never call the network:

```sh
pnpm --filter @yato/docs-sync test
```

## Repository configuration

Secrets:

- `OPENROUTER_API_KEY` — required; the same secret `pr-agent.yaml` uses.
- `DOCS_SYNC_TOKEN` — optional. A pull request opened with `GITHUB_TOKEN` does not start CI; add a fine-grained token with contents and pull-requests write access to run CI on the sync pull request.

Variables (optional):

- `DOCS_SYNC_MODEL` — default `openai/gpt-6.2-sol`.
- `DOCS_SYNC_FALLBACKS` — comma-separated fallbacks, default `google/gemini-4-neon`.

In the repository settings, turn on **Allow GitHub Actions to create and approve pull requests**; the workflow cannot open its pull request otherwise. The workflow runs weekly (Monday 03:17 UTC) and on demand, pushes only to the `docs-sync` branch, and opens one pull request or updates the one already open. A run that leaves `docs/` unchanged opens nothing.

## Resetting the sync point

`last_synced_sha` must be an ancestor of `HEAD`. After a force-push, or in a shallow clone, the run fails with `last_synced_sha <sha> is not an ancestor of HEAD; check out with fetch-depth: 0 or reset it in docs/.scaffold-docs.yml`. Set `last_synced_sha` to a recent commit and `last_synced_date` to the matching date, then commit the state file. The next run sends the changes since that commit.
