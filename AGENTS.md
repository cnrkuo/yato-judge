# AGENTS.md

YATO Judge: an online judge for school computer labs. Full-stack TypeScript monorepo (pnpm, Turborepo) plus a Go judge daemon.

## Layout

- `apps/api` — NestJS backend (`@yato/api`): modules under `src/modules/` (admin, auth, board, contest, judge, problem, submission, user), Drizzle ORM, RabbitMQ messaging, storage service.
- `apps/web` — React Router v7 app (`@yato/web`): routes, components, UI under `app/`; Playwright e2e in `scripts/e2e.mjs`.
- `packages/contract` — shared package (`@yato/contract`): ArkType schemas, enums, network parsing, the oRPC procedure table. Both apps import its built `dist/`. The root scripts build it first; when you run a package's own script (`pnpm --filter @yato/web test`) after changing it, build it yourself: `pnpm --filter @yato/contract build`.
- `packages/docs-sync` — private tool (`@yato/docs-sync`) run by the weekly **Docs sync** workflow: triage, revise and review `docs/` through OpenRouter, then open a pull request. See `packages/docs-sync/README.md`.
- `judge/` — Go daemon (module `github.com/cnrkuo/yato-judge/judge`): `cmd/yato-judge`, `internal/{sandbox,cgroup,checker,runner,judge,worker,api}`, plus `init/yato-init.c` (C, built with `build:judge`). Runs submissions under nsjail.
- `docs/` — user-facing docs (getting-started, diving-deeper, reference).

## Commands

Run from the repo root:

| Task | Command |
|---|---|
| Lint (biome) | `pnpm lint` (fix: `pnpm lint:fix`) |
| Typecheck | `pnpm typecheck` |
| Unit tests | `pnpm test` |
| Coverage (thresholds enforced) | `pnpm test:coverage` |
| Go tests | `pnpm test:judge` |
| Go lint (gofmt + vet + staticcheck) | `pnpm lint:judge` |
| Build everything | `pnpm build` (judge: `pnpm build:judge`) |
| Dev servers (contract, API, web) | `pnpm dev` (one: `pnpm dev:api`, `pnpm dev:web`) |
| Drizzle migrations | `pnpm db:generate` |
| e2e (needs the prod stack up) | `pnpm test:e2e` |

CI (`.github/workflows/ci.yaml`) runs: `pnpm lint`, `pnpm typecheck`, `pnpm test:coverage`, `sh judge/scripts/coverage.sh`, compose config validation, a full `docker/prod.sh` stack, and Playwright e2e against it. Judge sandbox tests need `kernel.apparmor_restrict_unprivileged_userns=0` (CI sets it with sysctl).

## Conventions

- `pnpm build`, `typecheck` and `test` run through Turborepo (`turbo.json`, plus one in `packages/contract` and `apps/web`) and replay unchanged packages from `.turbo/`. A task that reads a file outside its package must list it in `inputs`, or it replays a stale result. `--force` ignores the cache: `pnpm build --force`.
- Biome formats and lints everything under `apps/` and `packages/` except `apps/web/public` and `apps/api/migrations` (`biome.json`): single quotes, 2-space indent, 120 cols, trailing commas. Don't hand-format; run `pnpm lint:fix`.
- TypeScript is strict with `noUncheckedIndexedAccess` (`tsconfig.base.json`).
- A web component's styles live in a `.css.ts` file next to it (vanilla-extract). Colours and repeated sizes come from `apps/web/app/styles/tokens.ts`. A style that overrides one from another file imports it and builds on it: `style([menu, { … }])`.
- Runtime validation goes through ArkType schemas in `packages/contract` — never duplicate a shape in an app.
- Go code: gofmt-clean, `go vet` and staticcheck must pass.
- Coverage thresholds in `vitest.config.ts` sit just below current coverage; raise them when tests are added, never lower them to make a change pass.
- User-visible behavior changes get matching updates in `docs/`; security expectations live in `SECURITY.md` (threat model included).
- Docs sync: the weekly workflow revises `docs/` from `last_synced_sha` in `docs/.scaffold-docs.yml` and opens a pull request on `docs-sync`; reset that sha if history was rewritten. Configuration and phases are in `packages/docs-sync/README.md`. Do not commit the report or bypass the workflow by editing `docs/` wholesale from it.
