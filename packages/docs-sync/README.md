# @yato/docs-sync

This private tool keeps `docs/` in step with the code. It reads the changes since the last sync, and a model revises or adds the affected pages through the OpenRouter Chat Completions API. The weekly **Docs sync** workflow then opens the result as a pull request.

## How it works

The process is three phases with checks between them, not one free-form prompt:

1. **Triage** names the pages that the changes affect, and why. The tool refuses paths outside `docs/`.
2. **Revise** returns, for each page, `{ find, replace }` edits or the full text of a new page. An edit applies only when its `find` occurs exactly once. The tool reports the others.
3. **Review** checks the revised page against the changes and the page as it was. A rejected page gets one retry with the review's problems. After a second rejection, the tool drops it.

The documentation plan comes from `docs/overall-structure.md`. The sync point and audience come from `docs/.scaffold-docs.yml` (`last_synced_sha`, `last_synced_date`, `audience`). The tool writes only `docs/.scaffold-docs.yml` and the `docs/**/*.md` files that match `^docs/[a-z0-9-]+(/[a-z0-9-]+)*\.md$`.

The tool never sends these changes to the model:

- everything under `docs/`, `plans/` and `apps/api/migrations/meta/`
- `pnpm-lock.yaml`
- every `*.test.ts`, `*.test.tsx` and `*_test.go`

Patches are capped at 12,000 characters per file and 150,000 in total. Past that, the tool sends a file only as its name and line counts.

## Running it locally

Node 26 runs the TypeScript directly.

```sh
OPENROUTER_API_KEY=… pnpm --filter @yato/docs-sync start -- --dry-run
```

The dry run prints the triage and writes nothing. Without `--dry-run`, the run does these steps:

1. It writes the affected pages.
2. It updates the state file.
3. It writes its report to `DOCS_SYNC_REPORT` (default `docs-sync-report.md`).
4. It prints the changed files.

Check out with full history (`fetch-depth: 0`). Otherwise, the state file's sha may not be reachable.

Tests never call the network:

```sh
pnpm --filter @yato/docs-sync test
```

## Repository configuration

Secrets:

- `OPENROUTER_API_KEY` is required. `pr-agent.yaml` uses the same secret.
- `DOCS_SYNC_TOKEN` is optional. A pull request opened with `GITHUB_TOKEN` does not start CI. To run CI on the sync pull request, add a fine-grained token with write access to contents and pull requests.

Variables (optional):

- `DOCS_SYNC_MODEL` is the model. Its default is `anthropic/claude-haiku-5.5` in the workflow and `qwen/qwen4-35b-a3b` in a local run.
- `DOCS_SYNC_FALLBACKS` lists fallbacks, separated by commas. Its default is `openai/gpt-6-luna`.

In the repository settings, enable **Allow GitHub Actions to create and approve pull requests**. Without this setting, the workflow cannot open its pull request.

The workflow runs weekly (Monday 05:13 UTC) and on demand. It pushes only to the `docs-sync` branch, and opens one pull request or updates the open one. A run that leaves `docs/` unchanged opens nothing.

## Resetting the sync point

`last_synced_sha` must be an ancestor of `HEAD`. After a force-push, or in a shallow clone, the run fails with `last_synced_sha <sha> is not an ancestor of HEAD; check out with fetch-depth: 0 or reset it in docs/.scaffold-docs.yml`.

1. Set `last_synced_sha` to a recent commit.
2. Set `last_synced_date` to the matching date.
3. Commit the state file.

The next run sends the changes since that commit.
