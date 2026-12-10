# Roadmap plans

Implementation plans for the roadmap, from simplest to most involved. Each plan can be handed to an agent (or a person) on its own. Run them in this order: later plans name the pieces earlier ones add. Plans 2, 8 and 9 were written from the designs in [`specs/`](specs/), which each plan names under **Spec**.

| # | Plan | Depends on | Adds |
|---|---|---|---|
| 1 | [PDF statements](1-pdf-statements.md) | — | A PDF replaces the Markdown statement, drawn by `react-pdf` |
| 2 | [Interactive installer](2-install-script.md) | — | `curl … \| sh` asks for the site name, access, domain and TLS, guides DNS, and starts YATO behind Caddy |
| 3 | [Subtask display](3-subtask-display.md) | — | Subtasks tab and Subtask column on the submission page |
| 4 | [LLM docs sync](4-llm-docs.md) | — | A weekly workflow that revises `docs/` through OpenRouter and opens a pull request |
| 5 | [Problem package format](5-problem-format.md) | 1, 3 | `problem.yaml` packages, import and export, and subtasks stored by name |
| 6 | [Bulk import CLI](6-bulk-import.md) | 5 | API keys, `contest.yaml`, and `yato push` / `pull` / `login` |
| 7 | [Interactive problems](7-interactive-problems.md) | 5 | Interactors in the Go judge, gated by a judge feature flag |
| 8 | [Translations](8-translations.md) | — | Every web string in `messages/en.json`, a per-user Language setting, translatable API errors, and tools for translating into `zh-TW` |
| 9 | [Light mode](9-light-mode.md) | — | A light palette and a per-user Theme setting: Automatic, Light or Dark |

Migrations are numbered as they're generated: plan 1 takes `0012`, plan 5 `0013`, and the others the next free numbers.

Plans 8 and 9 both add a users column, a field to `SessionUserSchema` and `UpdateProfileInputSchema`, and a select to the Settings page's Preferences card. Either can go first; the second one adds to what the first created.

## Decisions to confirm before executing

Each plan's **Spec** section lists its decisions. These are the ones most worth a look:

- **Plan 1 uses `react-pdf` 11.1.0, not `@react-pdf-viewer/core`.**
  - `@react-pdf-viewer/core` was last released in March 2023 and needs `pdfjs-dist` 2 or 3, which have CVE-2024-4367.
  - The PDF is stored as an attachment, so it keeps the statement's visibility rules.
- **Plan 2:**
  - It supports x86_64 only, matching the published images.
  - Caddy runs as a service in `compose.prod.yaml`, behind a Compose profile, on the host's network.
  - Certificate files from another tool are watched by a systemd path unit, which force-reloads Caddy.
- **Plan 4 runs weekly and on demand,** not on every push. It never pushes to `master`.
- **Plan 5:**
  - subtasks select testcases by name pattern (`small-*`) and may overlap;
  - importing into an existing problem replaces everything, unlike the editor's testdata upload, which merges.
- **Plan 6:**
  - the CLI is TypeScript, released as one `yato.mjs` file that needs Node 22 or later;
  - API keys are for administrators only.
- **Plan 7:** an interactive problem's verdict comes from its interactor alone, by the four-step rule in the plan. There is no separate checker afterwards.
- **Plan 8:**
  - A cookie (`yato_locale`) mirrors a signed-in user's explicit language, so each request knows its locale before any API call. The root loader corrects it from the stored choice.
  - The earlier, unmerged attempt on `claude/i18n-support` is used as a reference, not merged.
  - The implementer writes no Chinese; `zh-TW.json` stays empty for the owner.
- **Plan 9:** Automatic renders dark on the server, and an inline script switches to light before the first paint. Without JavaScript, Automatic is dark.

## Dropped: replacing RabbitMQ

Replacing RabbitMQ with BullMQ was considered and dropped: RabbitMQ stays as it is.

## Deferred: virtual judging

The goal: administrators import problems from public online judges and have submissions judged there, as vjudge.net does. This touches most modules: problem sources, remote submission and status polling, and per-site accounts and rate limits. It is better built later as a plugin than in the core, so it has no plan yet.
