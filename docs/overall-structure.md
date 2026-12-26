# YATO Judge documentation plan

## Audiences

**Primary:** Teachers and contest organizers
Run YATO for a school computer lab: deploy it, author problems, run contests, import student accounts, watch judge machines. They care about the site working for their students, not about the code.

**Secondary:**
- Operators — sysadmins running YATO on their own servers: Docker deployment, reverse proxy, secrets, backups, scaling judge machines. They care about operations and security.

## Getting Started use case

**Deploy YATO and run your first contest** — a fresh server becomes a running site with a judged contest on it. Highest coverage: touches deployment, the web app, the problem and contest modules, the judging pipeline, the sandbox and the scoreboard — the whole path an organizer walks first.

## Getting Started outline (`getting-started.md`)

Each step names what the reader does, and which components it covers.

1. **Starting YATO on a server** — run the installer: its checks, questions and review screen; let lab computers trust the site; check it with `yato status`; or run a release bundle or a clone by hand with `docker/prod.sh`, and keep `.env.production`; meet the five services (web :3000, api :3001, PostgreSQL, RabbitMQ, judge). Covers: `docker/installer/`, `compose.prod.yaml`, `docker/prod.sh`, the Ubuntu user-namespaces sysctl note.
2. **Serving the site through TLS** — the installer's Caddy, or another web server in front; why `X-Forwarded-For` and `TRUSTED_PROXIES` matter for IP restriction and login rate limits. Covers: web server, reverse proxy, trust model.
3. **Creating the owner account** — made by the installer, or the first registered account; tour the admin page (users, judges, site settings incl. the IP-restriction switch). Covers: auth module, admin module, session cookie.
4. **Writing the first problem** — the problem editor: statement in Markdown (with TeX math), time/memory limits, submission opening, testdata zip upload, testcase preview, attachments. Covers: problem module, storage service, web problem editor (Monaco, MarkdownInput).
5. **Adding the students** — open registration, or bulk-import accounts with allowed lab networks (the import file format). Covers: auth, admin bulk import, `import-users.ts`.
6. **Creating a contest** — the contest editor: schedule (site timezone), ICPC vs IOI, registration type and password, problems as slots, language restriction, submission cooldown, freeze and penalty. Covers: contest module, contest form.
7. **Running the contest** — students register and submit; watch a submission get judged live (SSE verdict stream). Behind it: write queue → judge queue → long-polling fetch → nsjail run → report → scoring. Covers: submission module, messaging (RabbitMQ), judge daemon, sandbox, scoring.
8. **Reading the scoreboard** — the live scoreboard (ICPC penalty / IOI score), the freeze, CSV export, participants management. Covers: scoreboard builder, contest scoreboard page.

## Diving Deeper topics (`diving-deeper/<topic>.md`)

Selected by the user at the Phase 1 checkpoint (2026-12-09). Each gets its own file.

| Topic file | Headline | Intent | Covers |
|---|---|---|---|
| `architecture.md` | Mapping the system | What runs where and how the pieces talk: web ↔ API ↔ PostgreSQL/RabbitMQ ↔ judge fleet; the trust boundaries (proxy secret, judge tokens) | all services |
| `judging-pipeline.md` | Following a submission to its verdict | The path from submit click to stored verdict: reserved ids, the write queue, claims, reports, scoring, live events | submission module, messaging, judge module |
| `sandbox.md` | Keeping untrusted code inside its box | nsjail namespaces, seccomp policies, memory cgroups, yato-init, privilege dropping; where RE/TLE/MLE/RF come from | judge/internal/{sandbox,cgroup}, yato-init.c |
| `scoring.md` | Turning results into scores and verdicts | Verdict codes and their ordering, average vs subtask scoring, strict vs lenient output comparison, Presentation Error | scoring.ts, checker comparison |
| `checkers.md` | Writing a problem's own checker | testlib.h conventions, exit statuses, partial credit, how checkers are compiled and cached | judge/internal/checker, problem checker field |
| `interactive-problems.md` | Writing an interactive problem | The interactor's streams and argv, the verdict rule, limits, flushing, a complete guessing game | judge/internal/runner, problem editor, checker field |
| `authoring-problems.md` | Authoring problems and testdata | Statement Markdown and TeX, the testdata zip format and merge-on-upload semantics, attachments, tags, limits, previews | problem module, testdata services, web editor |
| `running-contests.md` | Running an ICPC or IOI contest | Phases, registration types, team states, freeze, ranking and tie-breaks, slots with variants, cooldowns, language limits | contest module |
| `lab-restriction.md` | Limiting accounts to lab machines | The IP-restriction switch, allowed networks, host numbers picking problem variants, bulk-import format | ip-gate, variants, admin import |
| `judge-machines.md` | Adding and tuning judge machines | Judge registration and tokens, the config file, language toolchains, long polling, fleets with mixed compilers, cgroup requirements, logs | judge/, judge module, admin judges page |
| `operating.md` | Operating the instance | Environment variables, upgrades, backups, troubleshooting stuck submissions and offline judges | compose files, prod.sh, config |

## Reference items (`reference/<module>.md`)

Selected by the user at the Phase 1 checkpoint (2026-12-09). Pure API spec, lookup-oriented.

- `reference/contract.md` — `@yato/contract`: enums (verdicts, levels, languages, states), schemas, network parsing, the full oRPC procedure table (auth, user, problem, submission, contest, board, admin, judge).
- `reference/problem-package.md` — the `yato/1` zip: `problem.yaml`, the file layout, defaults, errors, and what an import replaces.
- `reference/configuration.md` — every environment variable (API, web, compose), `.env.production` keys, judge `config.json` keys, in one lookup table.
