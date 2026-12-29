# YATO Judge documentation plan

## Audiences

**Primary:** Teachers and contest organizers.
They run YATO for a school computer lab: they deploy it, author problems, run contests, import student accounts and watch judge machines. They care about a site that works for their students, not about the code.

**Secondary:**
- Operators are sysadmins who run YATO on their own servers. Their work is the Docker deployment, the reverse proxy, secrets, backups and more judge machines. They care about operations and security.

## Getting Started use case

**Deploy YATO and run your first contest.** A fresh server becomes a running site with a judged contest on it. This use case has the highest coverage, because it is the whole path that an organizer walks first. It touches deployment, the web app, the problem and contest modules, the judging pipeline, the sandbox and the scoreboard.

## Getting Started outline (`getting-started.md`)

Each step names what the reader does, and which components it covers.

1. **Starting YATO on a server.** Run the installer: its checks, questions and review screen. Let lab computers trust the site, and check it with `yato status`. Or run a release bundle or a clone by hand with `docker/prod.sh`, and keep `.env.production`. Meet the five services (web :3000, api :3001, PostgreSQL, RabbitMQ, judge). Covers: `docker/installer/`, `compose.prod.yaml`, `docker/prod.sh`, the Ubuntu user-namespaces sysctl note.
2. **Serving the site through TLS.** Use the installer's Caddy, or another web server in front. Learn why `X-Forwarded-For` and `TRUSTED_PROXIES` matter for IP restriction and login rate limits. Covers: web server, reverse proxy, trust model.
3. **Creating the owner account.** The installer makes it, or it is the first registered account. Tour the admin page (users, judges, site settings with the IP-restriction switch). Covers: auth module, admin module, session cookie.
4. **Writing the first problem.** Use the problem editor: statement in Markdown (with TeX math), time/memory limits, submission opening, testdata zip upload, testcase preview, attachments. Covers: problem module, storage service, web problem editor (Monaco, MarkdownInput).
5. **Adding the students.** Use open registration, or bulk-import accounts with allowed lab networks (the import file format). Covers: auth, admin bulk import, `import-users.ts`.
6. **Creating a contest.** Use the contest editor: schedule (site timezone), ICPC vs IOI, registration type and password, problems as slots, language restriction, submission cooldown, freeze and penalty. Covers: contest module, contest form.
7. **Running the contest.** Students register and submit. Watch a judge process a submission live (SSE verdict stream). The path behind it is write queue → judge queue → long poll → nsjail run → report → scoring. Covers: submission module, messaging (RabbitMQ), judge daemon, sandbox, scoring.
8. **Reading the scoreboard.** Read the live scoreboard (ICPC penalty / IOI score), the freeze, CSV export, participants management. Covers: scoreboard builder, contest scoreboard page.

## Diving Deeper topics (`diving-deeper/<topic>.md`)

The user selected these at the Phase 1 checkpoint (2026-12-09). Each topic has its own file.

| Topic file | Headline | Intent | Covers |
|---|---|---|---|
| `architecture.md` | Mapping the system | What runs where and how the parts talk: web ↔ API ↔ PostgreSQL/RabbitMQ ↔ judge fleet. The trust boundaries (proxy secret, judge tokens) | all services |
| `judging-pipeline.md` | Following a submission to its verdict | The path from submit click to stored verdict: reserved ids, the write queue, claims, reports, scoring, live events | submission module, messaging, judge module |
| `sandbox.md` | Keeping untrusted code inside its box | nsjail namespaces, seccomp policies, memory cgroups, yato-init, privilege dropping. Where RE/TLE/MLE/RF come from | judge/internal/{sandbox,cgroup}, yato-init.c |
| `scoring.md` | Turning results into scores and verdicts | Verdict codes and their ordering, average vs subtask scoring, strict vs lenient output comparison, Presentation Error | scoring.ts, checker comparison |
| `checkers.md` | Writing a problem's own checker | testlib.h conventions, exit statuses, partial credit, how the judge compiles and caches checkers | judge/internal/checker, problem checker field |
| `interactive-problems.md` | Writing an interactive problem | The interactor's streams and argv, the verdict rule, limits, flushing, a complete guessing game | judge/internal/runner, problem editor, checker field |
| `authoring-problems.md` | Authoring problems and testdata | Statement Markdown and TeX, the testdata zip format and merge-on-upload semantics, attachments, tags, limits, previews | problem module, testdata services, web editor |
| `running-contests.md` | Running an ICPC or IOI contest | Phases, registration types, team states, freeze, ranking and tie-breaks, slots with variants, cooldowns, language limits | contest module |
| `lab-restriction.md` | Limiting accounts to lab machines | The IP-restriction switch, allowed networks, how host numbers select problem variants, bulk-import format | ip-gate, variants, admin import |
| `judge-machines.md` | Adding and tuning judge machines | Judge registration and tokens, the config file, language toolchains, long polling, fleets with mixed compilers, cgroup requirements, logs | judge/, judge module, admin judges page |
| `operating.md` | Operating the instance | Environment variables, upgrades, backups, how to troubleshoot stuck submissions and offline judges | compose files, prod.sh, config |

## Reference items (`reference/<module>.md`)

The user selected these at the Phase 1 checkpoint (2026-12-09). They are a pure API specification, made for lookup.

- `reference/contract.md` is `@yato/contract`: enums (verdicts, levels, languages, states), schemas, network parsing, the full oRPC procedure table (auth, user, problem, submission, contest, board, admin, judge).
- `reference/problem-package.md` is the `yato/1` zip: `problem.yaml`, the file layout, defaults, errors, and what an import replaces.
- `reference/configuration.md` is one lookup table with every environment variable (API, web, compose), `.env.production` keys, and judge `config.json` keys.
