# Educational Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-user IP restriction behind a site-wide switch, bulk user import on the admin page, variants by each student's allowed IP, and no self-renaming; contest lab addresses and the seat map removed.

**Architecture:** Allowed networks live on `users`; the switch in a single-row `site_settings`. `LabGate` becomes `IpGate` (user + address + switch). Variants read the host number from the user's first allowed address. Import is one all-or-none admin procedure.

**Tech Stack:** TypeScript, ArkType/oRPC contract, NestJS + Drizzle, React Router 8 + UI kit, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-educational-design.md`

## Global Constraints

- Login refusal text: "This account can only be used from its assigned computer."
- Restricted = switch on ∧ `level < ADMIN` ∧ `allowed_networks` non-empty; address inside one network (mapped IPv6 as IPv4).
- Host = last octet (IPv4) / last group (IPv6) of the first allowed entry's address; none → first variant.
- `allowed_networks`: at most 8 entries, normalised CIDR. Import: at most 300 users, all or none, errors per line, refuses existing or repeated usernames/emails.
- Switch cache 5 s, cleared on change. Migration `0006_educational`: add `users.allowed_networks`, `site_settings`; drop `contests.lab_networks`, `contest_users.host`, `contest_sightings`, `username_changes`.
- Pages write no class names (consistency tests).

## Review Focus

- Turning the switch on while a restricted student is logged in elsewhere → next request is a guest (Task 3 test).
- An import whose line 3 repeats line 1's email → nothing created, error names line 3 (Task 5 test).
- A student whose allowed entry is a network (`10.1.5.0/24`) → host is the base's last part (0) → first variant, no crash (Task 1 test).
- An administrator with allowed IPs while the switch is on → never blocked (Task 3 test).
- Settings page posting a `username` field (old form, crafted request) → ignored, name unchanged (Task 5 test).

---

### Task 1: Contract

**Files:** `packages/contract/src/networks.ts` (+ test), `schemas.ts` (+ test), `contract.ts`.

**Interfaces — produces:**
- `hostNumber(networks: readonly string[]): number | null` (networks.ts).
- `AllowedNetworksSchema` (≤ 8 valid entries); `AdminUserSchema.allowedNetworks: string[]`; `AdminUpdateUserInputSchema['allowedNetworks?']`; `ImportUsersInputSchema = { users: { username, email, password, allowedNetworks }[] ≤ 300 }`; `ImportUsersResultSchema = { created: number, errors: { index: number, message: string }[] }`; `SiteSettingsSchema = { ipRestriction: boolean }`.
- Routes: `admin.importUsers`, `admin.siteSettings`, `admin.updateSiteSettings`.
- Removed: `LabNetworksSchema` (renamed), `HostSchema`, `ContestFieldsSchema.labNetworks`, `ContestSchema.lab`, `ParticipantSchema.host`, `SightingSchema`, `SeatMapSchema`, `contest.seats`, `setParticipant.host`, `UpdateProfileInputSchema.username`, `USERNAME_CHANGES_*`.

- [ ] Failing tests: `hostNumber(['192.168.222.27/32']) === 27`, `(['10.1.5.0/24']) === 0`, `(['fd00::1:2/128']) === 2`, `([]) === null`; `AllowedNetworksSchema` rejects 9 entries and garbage; `ImportUsersInputSchema` rejects 301 users. Implement; contract tests and build pass; commit.

### Task 2: Database and repositories

**Files:** `schema.ts`, migration `0006_educational`, Create `modules/admin/site-settings.repository.ts`; remove `modules/contest/lab.repository.ts`; `persistence.module.ts`; `user.repository.ts` (drop username-change methods; `createMany(rows)` in a transaction; `existingNames(usernames, emails)`); `contest.repository.ts` (host from `users.allowed_networks`).

**Interfaces — produces:** `SiteSettingsRepository.ipRestriction(): Promise<boolean>`, `.setIpRestriction(on: boolean)`; `UserRepository.createMany(rows: NewUser[]): Promise<void>`, `.clashes(usernames: string[], emails: string[]): Promise<{ usernames: string[]; emails: string[] }>`; contest repository rows carry `allowedNetworks` where they carried `host`.

- [ ] Edit schema, generate and rename the migration; implement; API typecheck errors only in files Tasks 3–5 change; commit.

### Task 3: IP gate

**Files:** Create `modules/auth/ip-gate.ts` (+ test) replacing `lab-gate.ts`; `auth.service.ts` (+ test), `auth.module.ts`.

**Interfaces:** `IpGate.check(user: { level: number; allowedNetworks: readonly string[] }, address: string): Promise<boolean>` (true = allowed); `IpGate.forget()` clears the switch cache.

- [ ] Failing tests: switch off → allowed; on + outside → refused; on + inside (mapped) → allowed; admin → allowed; empty list → allowed; switch read once per 5 s. Auth: login refusal text, resolve → GUEST outside. Implement; pass; commit.

### Task 4: Contests without lab addresses

**Files:** `variants.ts` (+ test: null host → first; drop `repeatedTagWithoutLab`), `grants.ts`, `contest.service.ts` (+ test), `contest.controller.ts`, `submission.service.ts` (+ test), `scoreboard.ts` (+ test).

- [ ] Failing tests: participant without allowed IP sees the first variant; host 27 from `192.168.222.27/32` sees the second of two; repeated tags accepted without anything else; scoreboard counts via the user's host. Implement (remove seats, host editing, lab fields); pass; commit.

### Task 5: Users and admin

**Files:** `user.service.ts` (+ test), `admin.service.ts` (+ test), `admin.controller.ts`.

- [ ] Failing tests: `updateProfile` with `username` leaves it unchanged; `importUsers` creates all with hashed passwords and USER level; any invalid entry or clash → `{ created: 0, errors }` with indexes, nothing written; non-admin refused; `updateSiteSettings` stores and clears the gate cache; `updateUser` saves normalised `allowedNetworks`. Implement; pass; commit.

### Task 6: Web

**Files:** remove `routes/contest-seats.tsx`, `lib/seat-map.*`, seat classes/CSS; `routes.ts`; `components/contest-form.tsx`, `lib/contest-form.server.ts`, `lib/forms.server.test.ts`, `routes/contest-new.tsx`, `routes/contest-edit.tsx`, `routes/contest.tsx`, `lib/details.ts` (+ test, drop "Where"); `routes/settings.tsx`; `routes/admin.tsx` (new card), `routes/admin-user.tsx`; Create `lib/import-users.ts` (+ test); `README.md`.

**Interfaces:** `parseImport(text: string): { users: { line: number; username; email; password; allowedNetworks: string[] }[]; errors: { line: number; message: string }[] }`.

- [ ] Failing tests for `parseImport` (comments, blanks, missing fields, several IPs, bad IP quoted) and the details/form changes; implement pages; web tests and typecheck pass; commit.

### Task 7: Verify and ship

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.
- [ ] Live run: import 3 students (one bad line first → nothing created), switch on, login from the wrong address refused, right address works, session elsewhere is a guest, variants by host, switch off → anywhere; admin page in a browser.
- [ ] Self-review; push `claude/educational`.
