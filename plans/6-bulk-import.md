# Bulk Import CLI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An administrator runs `yato push <paths…>` on their own computer to create or update many problems (plan 5's packages) and whole contests (`contest.yaml`) on a YATO site. Re-running it updates what it created, instead of duplicating it.

**Architecture:**
- **API keys.** Administrators create keys on the admin page. A key is a bearer token with the `yato_key_` prefix, stored hashed, and the API accepts it wherever it accepts a session token.
- **The gateway.** The site's `/rpc/*` gateway relays a client's own `Authorization: Bearer yato_key_…` header when the request has no session cookie. The body limit admits package uploads to `/rpc/problem/importPackage` from administrators' keys.
- **The CLI.** A new workspace package, `@yato/cli`, calls the site through that gateway with the oRPC contract client, as the browser does.
  - It imports each problem with plan 5's `problem.importPackage`, and builds contests with the existing `contest.create` and `contest.update`.
  - It remembers which site ids its paths became in `.yato-sync.json`.
- **Distribution.** Releases attach the CLI as one bundled file, `yato.mjs`, run with Node.

**Tech Stack:** TypeScript, `@orpc/client` with `OpenAPILink` (as `apps/web/app/lib/orpc.ts`), ArkType, `yaml` 2.9.1, `fflate`, esbuild, NestJS, Drizzle, Vitest.

**Spec:** the owner's roadmap item "a CLI-ish method to import problems and/or contests in bulk". Decisions:
- **A command-line tool, not a web bulk-upload page.** Bulk work is repeatable and lives in folders; the web keeps the single-package import from plan 5.
- **TypeScript and Node, not Go.** The CLI reuses the contract's types and schemas: the manifest is checked before upload, and calls are typed. Releases carry it as one file, so `node yato.mjs` is all a teacher runs. It needs Node 22 or later.
- **Contests are built from existing procedures.** No new server-side contest import exists; the CLI imports the problems, then creates or updates the contest.
- **API keys belong to administrators only,** act as their owner, never expire, and can be revoked. This is the first non-browser way into the site, so it stays narrow.
- **This plan comes after plan 5** (`problem.importPackage`, `ProblemManifestSchema`, `PACKAGE_FORMAT`).

The `contest.yaml` of format `yato/1`:

```yaml
format: yato/1
title: Midterm exam               # 1–200 characters
description: ''                   # Markdown
style: icpc                       # icpc | ioi
start: 2027-03-01T09:00:00+08:00  # ISO 8601 with an offset
end: 2027-03-01T12:00:00+08:00
registration: open                # closed | open | permit-required | password
password: ''                      # with registration: password
freeze_minutes: 60
penalty_minutes: 20
languages: []                     # Language values (c, cpp, py3, …); empty for any
cooldown_seconds: null            # null for the site's default
problems:                         # at most 52; the same tag twice makes a slot with variants
  - tag: A
    package: problems/a-plus-b    # a package folder or .zip, relative to this file
  - tag: B
    id: 42                        # or an existing problem on the site
    state: readonly               # hidden | normal | readonly; default normal
```

## Global Constraints

- **API keys:**
  - the token is `yato_key_` followed by 32 random bytes in base64url;
  - only its SHA-256 is stored, as sessions are;
  - the full key is shown exactly once, at creation.
- **A key acts with its owner's rights,** and goes through the same lab IP restriction (`ip-gate.ts`) as that owner's sessions. Keys of an owner who stops being an administrator stop working.
- **The gateway relays a client `Authorization` header only when it holds a `yato_key_` token and the request has no session cookie.** Its other checks (procedure pattern, `BLOCKED`, cross-origin) still apply.
- **The CLI's credentials file is `$XDG_CONFIG_HOME/yato/credentials.json`** (default `~/.config/yato/`; `%APPDATA%\yato\` on Windows), written with mode `0600`. The environment variables `YATO_SITE` and `YATO_API_KEY` override it.
- **The CLI never prints a key.**
- **`.yato-sync.json`** sits in the current working directory. Its shape is `{ "<site origin>": { "<path relative to cwd, with />": <id> } }`.
- Runtime shapes, including the contest file, live in `packages/contract`.
- User-visible changes get docs: `docs/reference/cli.md` (new), `docs/reference/contest-file.md` (new) and `docs/getting-started.md` (one pointer).
- Coverage thresholds in `vitest.config.ts` are never lowered. Add `packages/cli/src/**/*.ts` to coverage `include`.

## Review Focus

- **A problem or contest saved in `.yato-sync.json` was deleted on the site, or the file came from another site.** The CLI gets "not found" for that id. It must say so and stop for that item, `<path>: problem <id> no longer exists on <site>; remove it from .yato-sync.json to create a new one`, and never silently create a duplicate. (Task 4 test.)
- **A contest whose problems partly fail to import.** The contest isn't created or updated. Problems that did import stay, and are recorded, so a re-run continues from them. (Task 4 test.)
- **A key sent with a session cookie by a browser.** The cookie wins and the header is ignored, so a page can't swap in another identity. (Task 2 test.)
- **A revoked key.** It's refused at the next call, as a guest: the API treats unknown tokens that way, and the CLI reports "The API key was refused; run yato login again". (Task 1 and Task 4 tests.)
- **Time zones.** `start: 2027-03-01T09:00:00` without an offset is refused with "start needs a time zone offset, e.g. +08:00". (Task 3 test.)

---

### Task 1: API keys

**Files:**
- Modify: `apps/api/src/database/schema.ts`. New table `api_keys`:
  - `id`;
  - `userId` (FK users, cascade);
  - `name varchar(60)`;
  - `tokenHash varchar(64) unique`;
  - `createdAt`;
  - `lastUsedAt timestamptz null`.
- Create: the next migration, `apps/api/migrations/00NN_api_keys.sql`, via `pnpm --filter @yato/api exec drizzle-kit generate --name api_keys`.
- Create: `apps/api/src/modules/auth/api-key.repository.ts`, `api-key.service.ts`, each with tests.
- Modify:
  - `apps/api/src/modules/auth/auth.service.ts` (`resolve`);
  - `packages/contract/src/contract.ts` and `schemas.ts`: an `apiKey` namespace with `list`, `create` and `revoke`;
  - the auth module's controller;
  - `apps/web/app/routes/admin.tsx`: an "API keys" card with create, the key shown once, list and revoke.
- Test: the files beside each; `apps/web/app/routes/admin-page.test.tsx` (or the existing admin page test).

**Interfaces:**
- Produces:
  - `ApiKeySchema = { id, name, createdAt, lastUsedAt: TimestampSchema.or('null') }`.
  - `contract.apiKey.create({ name })`, which returns `{ key: ApiKeySchema, token: string }`.
  - `contract.apiKey.list()`, which returns `ApiKeySchema[]`.
  - `contract.apiKey.revoke({ id })`, which returns `Ok`.
  - All three are for administrators only, and act on the caller's own keys.
  - `AuthService.resolve(token, address)` recognises `yato_key_` tokens. It sets `lastUsedAt` at most once a minute per key, so polling doesn't write on every call.

- [ ] **Step 1: Write the failing tests:**
  - `create` by an administrator returns a token matching `/^yato_key_[A-Za-z0-9_-]{43}$/` and stores only its SHA-256.
  - `create` by a non-administrator is a `ForbiddenError`.
  - `resolve` with that token gives the owner's actor; after `revoke`, it gives the guest.
  - `resolve` for an owner demoted from administrator gives the guest.
  - Two `resolve` calls 10 s apart update `lastUsedAt` once.
  - The admin page shows the token once, after the create action, with the sentence "Copy this key now; it won't be shown again."
- [ ] **Step 2:** Run `pnpm --filter @yato/api exec vitest run src/modules/auth`. Expected: FAIL.
- [ ] **Step 3:** Implement. Generate tokens with `randomBytes(32).toString('base64url')`.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: API keys for administrators`.

### Task 2: The gateway and body limit for keys

**Files:**
- Modify: `apps/web/app/routes/rpc.ts`, `apps/web/app/lib/body-limit.server.ts` and the server entry that builds `BodyLimits.mayUpload` (find it with `grep -rn mayUpload apps/web/app`)
- Test: `apps/web/app/routes/rpc.test.ts` (or the existing gateway test), `apps/web/app/lib/body-limit.server.test.ts`

**Interfaces:**
- Consumes: `yato_key_` tokens (Task 1).
- Produces:
  - `/rpc/*` forwards `Authorization: Bearer yato_key_…` from the client when there's no session token;
  - `UPLOAD_PATH` also matches `/rpc/problem/importPackage`;
  - `mayUpload` accepts a request whose bearer key belongs to an administrator. It asks the API with `user.me` (or the procedure the session check uses) and that key.

- [ ] **Step 1: Write the failing tests:**
  - **Key, no cookie:** a request with `Authorization: Bearer yato_key_x` reaches the fake upstream with that header.
  - **Cookie and key:** the upstream sees the session's token, not the key.
  - **Other tokens:** `Authorization: Bearer abc` (not a key) is not forwarded.
  - **Upload size:** a 50 MB POST to `/rpc/problem/importPackage`:
    - passes with an administrator's key;
    - gets 413 with a non-administrator's key;
    - gets 413 with no credentials.
- [ ] **Step 2:** Run `pnpm --filter @yato/web exec vitest run app/routes/rpc.test.ts app/lib/body-limit.server.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Rerun the tests. Expected: PASS. Add a sentence on API keys to `SECURITY.md`'s threat model: what a stolen key can do, and how to revoke it.
- [ ] **Step 5:** Commit `feat(web): API keys through the /rpc gateway`.

### Task 3: The contest file in the contract

**Files:**
- Create: `packages/contract/src/contest-file.ts`, exported from `index.ts`. Test: `contest-file.test.ts`

**Interfaces:**
- Produces:

```ts
export const ContestManifestSchema: Type<ContestManifest>; // keys as in the plan's example, defaults applied
export type ContestProblemRef = { tag: string; state: ContestProblemState } & ({ package: string } | { id: number });
/** The contest.create input once every problem reference is a site id. */
export function contestInput(manifest: ContestManifest, ids: (ref: ContestProblemRef) => number): ContestCreateInput;
```

- [ ] **Step 1: Write the failing tests:**
  - **Conversion:** the plan's example, with `ids` mapping `problems/a-plus-b` to 7, gives a `ContestCreateInput` with:
    - `style: 'icpc'`, `registerType: RegisterType.OPEN`;
    - `freezeSec: 3600`, `penaltySec: 1200`, `submitCooldownSec: null`;
    - `problems: [{ problemId: 7, tag: 'A', state: NORMAL }, { problemId: 42, tag: 'B', state: READONLY }]`;
    - `startAt` equal to `new Date('2027-03-01T01:00:00Z').toISOString()`.
  - **Refused:**
    - a problem entry with both `package` and `id`;
    - a `start` without an offset, with the message in Review Focus;
    - `end` before `start`;
    - `registration: password` with an empty `password`.
- [ ] **Step 2:** Run `pnpm --filter @yato/contract test`. Expected: FAIL.
- [ ] **Step 3:** Implement and rebuild the contract.
- [ ] **Step 4:** Rerun the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(contract): the contest file format`.

### Task 4: The CLI

**Files:**
- Create: `packages/cli/package.json`:
  - `"name": "@yato/cli"`, `"private": true`, `"type": "module"`, `"bin": { "yato": "src/main.ts" }`;
  - scripts `start: node src/main.ts`, `build: esbuild src/main.ts --bundle --platform=node --format=esm --target=node22 --outfile=dist/yato.mjs`, `typecheck` and `test`;
  - dependencies `@yato/contract` (workspace), `@orpc/client`, `@orpc/openapi-client` and `@orpc/contract` (the web's ranges), `fflate`, and `yaml: 2.9.1`;
  - devDependencies `esbuild`, `typescript` and `vitest`.
- Create: `packages/cli/tsconfig.json`, set up like `packages/docs-sync` in plan 4 (`noEmit`, `allowImportingTsExtensions`, `erasableSyntaxOnly`).
- Create, each with a `*.test.ts` beside it:
  - `packages/cli/src/credentials.ts`;
  - `src/sync-file.ts`;
  - `src/pack.ts`, which zips a package folder;
  - `src/push.ts`;
  - `src/pull.ts`;
  - `src/main.ts`, which parses arguments with `node:util` `parseArgs`.
- Modify: `vitest.config.ts` (coverage `include`)

**Interfaces:**
- Consumes: Task 1–3, plus plan 5's `problem.importPackage`, `problem.exportPackage`, `ProblemManifestSchema` and `PACKAGE_FORMAT`.
- Produces, as commands:
  - `yato login [--site URL]` prompts for the key without echoing it. It checks the key with one call, then saves it.
  - `yato push <path…> [--dry-run]`. Each path is one of:
    - a package folder (it has `problem.yaml`);
    - a package `.zip`;
    - a `contest.yaml`;
    - a folder, searched one level deep for these.
  - `yato pull <problemId> [dir]` exports a problem and unpacks it into `dir` (default `problem-<id>`).
  - Exit codes: 0 when everything succeeded, 1 when any item failed, 2 for usage errors.
- Produces, as modules:

```ts
export interface Site { origin: string; key: string }
export type Client = ContractRouterClient<typeof contract>;
export function clientFor(site: Site, fetchImpl?: typeof fetch): Client; // OpenAPILink to `${origin}/rpc`
export interface PushOutcome { path: string; kind: 'problem' | 'contest'; id?: number; created?: boolean; error?: string }
export function push(paths: string[], deps: { client: Client; cwd: string; site: Site; dryRun: boolean; log: (line: string) => void }): Promise<PushOutcome[]>;
```

- [ ] **Step 1: Write the failing tests,** with a fake `Client` recording calls and a temporary directory:
  - **New problems:** pushing two package folders with no sync file calls `importPackage` twice without `problemId`. It writes `.yato-sync.json` with both ids, and logs `problems/a-plus-b: created problem 7`.
  - **Re-run:** a second push passes the saved `problemId`s and logs `updated problem 7`.
  - **Deleted problem:** a saved id the site answers `NOT_FOUND` for gives the error in Review Focus. No `importPackage` call is made without `problemId` for it.
  - **Contest:** `contest.yaml` with packages A and C and `id: 42` for B imports A and C, then calls `contest.create` with `contestInput(...)`, and records the contest id under `contest.yaml`. A re-run calls `contest.update` with that id.
  - **Partial failure:** if C's import fails, `contest.create` isn't called, A's id is recorded, and the exit code is 1.
  - **Dry run:** `--dry-run` makes no client call. It reports manifest errors from `ProblemManifestSchema` and `ContestManifestSchema`, as `<path>: problem.yaml: <summary>`.
  - **`pack`:** zipping a folder keeps `problem.yaml` at the root and leaves out dotfiles and `.yato-sync.json`.
  - **Credentials:** `credentials.ts` writes mode `0600`, and `YATO_API_KEY` overrides the file.
  - **Refused key:** a 401/403 from a refused key gives "The API key was refused; run yato login again".
- [ ] **Step 2:** Run `pnpm install && pnpm --filter @yato/cli test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
  - **Order:** items run one at a time, problems before contests. A contest's own packages are imported as part of it, and so are recorded under their own paths.
  - **Sync file:** write it after every successful item, so an interrupted run keeps its progress.
- [ ] **Step 4:** Run `pnpm --filter @yato/cli test && pnpm --filter @yato/cli build && node packages/cli/dist/yato.mjs --help`. Expected: PASS, then the usage text.
- [ ] **Step 5:** Commit `feat(cli): yato push, pull and login`.

### Task 5: Release, docs and an end-to-end check

**Files:**
- Modify:
  - `docker/release.sh`: `bundle` runs `pnpm --filter @yato/cli build` and copies `packages/cli/dist/yato.mjs` to `dist/yato.mjs`; `publish` uploads it next to the tarball;
  - `docker/release.test.sh`: the publish case expects `dist/yato.mjs` among the uploaded files;
  - `.github/workflows/release.yaml`: if its `bundle` job lacks Node, add the `pnpm/action-setup@v6` step and `pnpm i --frozen-lockfile` before the bundle step.
- Create: `docs/reference/cli.md`, `docs/reference/contest-file.md`
- Modify: `docs/getting-started.md` (a pointer in the "Writing the first problem" step), `apps/web/scripts/e2e.mjs`

- [ ] **Step 1:** Extend `release.test.sh` first. Run `sh docker/release.test.sh`. Expected: FAIL on the new expectation.
- [ ] **Step 2:** Change `release.sh` and the workflow. Rerun the script. Expected: PASS.
- [ ] **Step 3:** In `e2e.mjs`, after the package import step:
  - create an API key on `/admin`;
  - run `node packages/cli/dist/yato.mjs push <tmp>/contest` with `YATO_SITE` and `YATO_API_KEY`, where `<tmp>/contest` holds the exported package and a `contest.yaml` that uses it;
  - check that `/contests` lists the contest title;
  - run it again, and check that the problem count on `/problems` didn't grow.
- [ ] **Step 4:** Write the two reference pages, taking the CLI's `--help` text and this plan's example. Then run `pnpm lint && pnpm typecheck && pnpm test` and, with the stack up, `pnpm test:e2e`. Expected: all pass.
- [ ] **Step 5:** Commit `feat: release the yato CLI; docs`.
