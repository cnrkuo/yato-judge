# Security Policy

## System and Scope

YATO Judge is an open-source online judge for school computer labs. This
repository covers the web app (`apps/web`, React Router + Hono SSR), the API
(`apps/api`, NestJS + oRPC), the shared contract (`packages/contract`,
ArkType schemas), the judge daemon (`judge/`, Go), the Compose deployment
(`compose.prod.yaml`, `docker/`) and the CI workflows.

Deployment exposes the web server on port 3000 behind a TLS reverse proxy.
The API binds to loopback or an internal network, the judge runs on an
internal-only network with no egress, and PostgreSQL and RabbitMQ are never
published.

Important assets: student accounts and sessions, submitted code and results,
problem testdata (expected answers are secret from contestants), contest
integrity (scoreboard, freeze, variants, cooldowns), judge tokens, and the
integrity of the judge host.

Important operations: registration and login, problem authoring (statements,
testdata, attachments), submission and judging, contests and scoreboards,
administrative user management and bulk import, and judge fleet management.

Design notes live in `docs/`: `docs/diving-deeper/architecture.md` maps the
system, `docs/reference/contract.md` specs every procedure, and
`docs/reference/configuration.md` lists every knob.

## Reporting a Vulnerability

Report security vulnerabilities through GitHub's private vulnerability
reporting: the **Security** tab of this repository, then **Report a
vulnerability**. The report stays private between you and the maintainers
until a fix is ready, and you are credited in the published advisory if you
wish. By email, write to security@cnrkuo.com. Please do not open a public
issue for an unpatched vulnerability.

A useful report includes what you found, the component or procedure it
concerns, steps to reproduce, and the impact you observed.

## Threat Model and Trust Boundaries

The primary attacker is a contestant: an authenticated user who submits
arbitrary code and reaches every public surface. Secondary actors are
anonymous guests, network attackers (man-in-the-middle, spoofed forwarding
headers), a compromised administrator account, and a leaked judge token.

Attacker-controlled inputs include: submission code; testdata zips and
attachment files and names; every Markdown surface (statements, nicknames,
introductions, announcements, contest descriptions, board content);
usernames and e-mail addresses; cookies and bearer tokens;
`X-Forwarded-For` and `User-Agent`; multipart fields; checker and interactor
source and bulk-import files (administrator-only, but parsed like any
untrusted input).

Trust boundaries, with the code that enforces them:

1. Browser to web server: the session cookie is http-only and SameSite=Lax,
   and the `/rpc` gateway (`apps/web/app/routes/rpc.ts`) refuses the
   `auth/*`, `judge/*`, `problem/upload*` and `problem/importPackage`
   procedures and cross-origin calls.
2. Web server to API: forwarded visitor addresses are believed only with the
   shared `PROXY_SECRET`, compared in constant time
   (`apps/api/src/common/client-address.ts`).
3. API to judge: judge machines authenticate with their own bearer token,
   stored as a SHA-256 hash, on an internal-only network. A judge downloads
   only the testdata of a submission it holds.
4. Judge to submission: every run happens in a fresh nsjail jail with its
   own seccomp policy, memory cgroup, rlimits and uid
   (`judge/internal/sandbox/`). An interactive testcase runs its interactor
   in a second jail of its own; two pipes are the only connection, so
   neither program sees the other's files or memory.
5. Viewer levels: guest, user, administrator
   (`apps/api/src/common/actor.ts`); problem statements, source code,
   testdata and checker source each carry their own visibility rule.

## Security Invariants

- **Untrusted code runs only inside its jail.** A solution passes a narrow
  syscall whitelist, has no network, is bounded by rlimits and a memory
  cgroup, and sees a filesystem built from scratch. The judge refuses to
  start when its sandbox self-test fails (fail closed).
- **An interactive testcase keeps both programs confined.** The interactor is
  compiled like a checker and runs in a second jail with the build policy and
  its own limits; the only data crossing between the two jails is pipe
  bytes. A submission is handed only to a judge that announced the
  `interactive` feature, so an older judge never runs an interactor as a
  checker.
- **Testdata and expected answers stay secret from contestants.** Preview,
  upload and file procedures are editor-only; testcase downloads are
  octet-stream with `no-store`; a Wrong Answer message names the position of
  a mistake, never its content.
- **Credential hygiene.** Bearer tokens are 32 random bytes and stored only
  as SHA-256 hashes; passwords use scrypt; changing a password ends every
  other session; a banned account cannot log in. Users list and end only
  their own sessions, and the list carries no token or token hash. The
  browser and system names in it come from an unverified `User-Agent`: they
  are display text, and nothing may trust them.
- **The owner account is made before anyone else can reach the site.** The
  installer registers it while only the database, the queue and the API run,
  the API on loopback. The password goes there through a pipe. It is in no
  command line, file, log or other program's environment. The installer's log
  (`/var/log/yato.log`) can be read only by root and, while the installer runs,
  by whoever runs it. A site that already runs without an account is open to
  everyone until then. If somebody registers there first, the installer names
  that account and returns 1.
- **Limits are applied before expensive work.** Login, registration and
  contest-password attempts are counted at admission, before any password is
  hashed; a submission slot is taken by one locked `UPDATE`, so concurrent
  requests cannot both pass a rate limit.
- **Address trust is explicit.** `X-Forwarded-For` is believed only from the
  web server or loopback; IPv6 clients are keyed by their /64 network, so a
  host cannot take a fresh address for every try.
- **Parsing is bounded at every layer.** Request bodies are capped in the web
  server and the API; testdata and package zips are charged by the bytes they
  actually unpack against a budget of four times the upload limit; attachments
  hold to 32 MiB however they arrive and a name regex; code holds to
  100 000 characters; TeX rendering has expansion and size limits; a
  testcase preview reads only the first 64 KiB.
- **Rendered output is escaped.** Markdown is sanitized through a whitelist
  that strips raw HTML; attachments display inline only for known-safe
  types; CSV exports defuse spreadsheet formulas.
- **The C++ reference opens only to administrators and to those a contest
  allows.** The web server asks the API before it sends any file of the book,
  and sends none when the API cannot be reached. Its pages are `no-store`, so
  none outlives the permission in a cache. Every script is removed when the
  archive is unpacked, and a page that still has one stops the build.
- **Storage is path-safe.** Blob keys are resolved and prefix-checked
  against `DATA_DIR`; testdata and cache names are content hashes.
- **Judging is exclusive.** A claim is a conditional update, a result is
  written only by the judge holding the claim, and stale claims are re-queued
  by the sweeper.
- **The judge host is privilege-separated.** The container drops to an
  unprivileged uid with no capabilities and no-new-privileges under a pinned
  seccomp profile; submissions run as nobody inside their user namespaces.

## Reportable Findings and Severity Context

- **Critical:** a sandbox escape or break of jail containment; compromise of
  a judge token, which would allow queue poisoning or testdata theft;
  authentication bypass or privilege escalation to administrator.
- **High:** leakage of testdata or expected answers to a non-editor; stored
  cross-site scripting on a rendered Markdown surface; a scoreboard
  integrity break (freeze bypass, variant spoofing, hidden participant rows
  shown); reading another user's submissions or code beyond the access rules.
- **Medium:** rate-limit bypass enabling credential stuffing at scale;
  denial of service within the documented limits; session fixation or cookie
  handling flaws; an open redirect beyond the same-site `?next=` sanitizing.
- **Low:** verbose error information beyond the documented messages; header
  gaps beyond the documented set.

Reachability matters: prefer findings a contestant can reach.
Administrator-only surfaces remain reportable, because an administrator
account can be compromised, and SameSite=Lax plus the gateway's origin check
are mitigations, not guarantees.

## Out of Scope and Exclusions

- The operator's reverse-proxy and TLS configuration outside this repository.
  The README states the requirements; a misconfigured `TRUSTED_PROXIES` is
  an operator risk, not a code finding.
- The operational state of any live instance, including the demo site. This
  policy covers the code.
- Third-party dependency advisories are managed by dependabot, renovate and
  CI, and are not reportable findings here.

## Known Limitations and Compensating Controls

- The events exchange is best effort: events only ever repeat or hint at
  what the database holds, so a broker outage degrades watching pages, never
  integrity.
- A site with a certificate made on the server hands its authority out over
  plain HTTP (`/trust` and `/yato-ca.crt`), because a browser that doesn't
  trust the site yet can get it no other way. Whoever controls the network at
  that moment could hand out another one; `yato status` prints the SHA-256 of
  the real one to compare. A computer that trusts the authority accepts every
  certificate it signs, for any site. Its key never leaves Caddy's
  `caddy_data` volume, which makes that volume and its backups as sensitive as
  `.env.production`.
- The judge's cache may be shared between machines; entries are verified by
  SHA-256 before their atomic rename, and the cache is never authoritative.
- Containment dependencies are pinned: nsjail at a pinned commit, testlib.h
  at a pinned version, and `judge/seccomp.json` regenerated from a pinned
  profile with a checksum, verified by `check-seccomp.sh` (both that the
  profile suffices and that it is not unconfined) and `judge-selftest.sh`.
- The C++ reference is a third party's archive, committed unchanged. The
  build refuses a file whose SHA-256 is not the one in
  `apps/web/scripts/unpack-cppreference.ts`.
- A profile picture URL is user-set and rendered client-side, so a third
  party can learn that a profile was viewed. Nothing is fetched server-side.
- Coverage floors ratchet upward (86/85/83/88 for the node side, 88% lines
  for the judge), and pure wiring files are excluded from coverage
  (`codecov.yml`).