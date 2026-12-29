# Security Policy

## System and Scope

YATO Judge is an open-source online judge for school computer labs. This
repository covers these parts:

- the web app (`apps/web`, React Router + Hono SSR)
- the API (`apps/api`, NestJS + oRPC)
- the shared contract (`packages/contract`, ArkType schemas)
- the judge daemon (`judge/`, Go)
- the Compose deployment (`compose.prod.yaml`, `docker/`)
- the CI workflows

A deployment exposes the web server on port 3000 behind a TLS reverse proxy.
The API binds to loopback or an internal network, and the judge runs on an
internal-only network with no egress. PostgreSQL and RabbitMQ never have a
published port.

These are the important assets:

- student accounts and sessions
- submitted code and results
- problem testdata (expected answers are secret from contestants)
- contest integrity (scoreboard, freeze, variants, cooldowns)
- judge tokens
- the integrity of the judge host

These are the important operations:

- registration and login
- problem authoring (statements, testdata, attachments)
- submission and judging
- contests and scoreboards
- administrative user management and bulk import
- judge fleet management

Design notes are in `docs/`. `docs/diving-deeper/architecture.md` maps the
system, `docs/reference/contract.md` specifies every procedure, and
`docs/reference/configuration.md` lists every setting.

## Reporting a Vulnerability

Report security vulnerabilities through GitHub's private vulnerability
reporting: open the **Security** tab of this repository, then **Report a
vulnerability**. The report stays private between you and the maintainers until
a fix is ready. If you wish, the published advisory credits you. By email,
write to security@cnrkuo.com. Please do not open a public issue for an
unpatched vulnerability.

A useful report includes what you found, the component or procedure that it
concerns, the steps to reproduce it, and the impact that you observed.

## Threat Model and Trust Boundaries

The primary attacker is a contestant: an authenticated user who submits
arbitrary code and reaches every public surface. These are the secondary
actors:

- anonymous guests
- network attackers (man-in-the-middle, spoofed forwarding headers)
- a compromised administrator account
- a leaked judge token

The inputs that an attacker controls include these:

- submission code
- testdata zips, and attachment files and names
- every Markdown surface (statements, nicknames, introductions, announcements,
  contest descriptions, board content)
- usernames and e-mail addresses
- cookies and bearer tokens
- `X-Forwarded-For` and `User-Agent`
- multipart fields
- checker and interactor source and bulk-import files (administrator-only, but
  parsed like any untrusted input)

These are the trust boundaries, with the code that enforces them:

1. Browser to web server: the session cookie is http-only and SameSite=Lax. The
   `/rpc` gateway (`apps/web/app/routes/rpc.ts`) refuses cross-origin calls. It
   also refuses the `auth/*`, `judge/*`, `problem/upload*` and
   `problem/importPackage` procedures.
2. Web server to API: the API trusts forwarded visitor addresses only with the
   shared `PROXY_SECRET`, which it compares in constant time
   (`apps/api/src/common/client-address.ts`).
3. API to judge: judge machines authenticate with their own bearer token, on an
   internal-only network. The API stores the token as a SHA-256 hash. A judge
   downloads only the testdata of a submission that it holds.
4. Judge to submission: every run happens in a fresh nsjail jail with its own
   seccomp policy, memory cgroup, rlimits and uid (`judge/internal/sandbox/`).
   An interactive testcase runs its interactor in a second jail of its own. Two
   pipes are the only connection, so neither program sees the other's files or
   memory.
5. Viewer levels: guest, user and administrator
   (`apps/api/src/common/actor.ts`). Problem statements, source code, testdata
   and checker source each carry their own visibility rule.

## Security Invariants

- **Untrusted code runs only inside its jail.** A solution passes a narrow
  syscall whitelist and has no network. Rlimits and a memory cgroup bound it,
  and it sees a filesystem built from scratch. The judge refuses to start when
  its sandbox self-test fails (fail closed).
- **An interactive testcase keeps both programs confined.** The judge compiles
  the interactor like a checker, and runs it in a second jail with the build
  policy and its own limits. The only data that crosses between the two jails
  is pipe bytes. The API gives an interactive submission only to a judge that
  announced the `interactive` feature. Thus an older judge never runs an
  interactor as a checker.
- **Testdata and expected answers stay secret from contestants.** Preview,
  upload and file procedures are editor-only. Testcase downloads are
  octet-stream with `no-store`. A Wrong Answer message names the position of a
  mistake, never its content.
- **Credential hygiene.** Bearer tokens are 32 random bytes, and the API stores
  only their SHA-256 hashes. Passwords use scrypt, and a password change ends
  every other session. A banned account cannot log in.

  Users can list and end only their own sessions, and the list carries no token
  or token hash. The browser and system names in it come from an unverified
  `User-Agent`. They are display text, and nothing may trust them.
- **The installer makes the owner account before anyone else can reach the
  site.** It registers the account while only the database, the queue and the
  API run, with the API on loopback. The password goes to the API through a
  pipe. It is in no command line, file, log or other program's environment.

  Only root can read the installer's log (`/var/log/yato.log`). While the
  installer runs, the user who runs it can read the log too. A site that
  already runs without an account is open to everyone until the installer makes
  one. If somebody registers there first, the installer names that account and
  returns 1.
- **Limits apply before expensive work.** The API counts login, registration
  and contest-password attempts at admission, before it hashes any password.
  One locked `UPDATE` takes a submission slot, so concurrent requests cannot
  both pass a rate limit.
- **Address trust is explicit.** The API trusts `X-Forwarded-For` only from the
  web server or loopback. It keys IPv6 clients by their /64 network, so a host
  cannot take a fresh address for every try.
- **Parsing is bounded at every layer:**
  - The web server and the API cap request bodies.
  - Testdata and package zips have a budget of four times the upload limit,
    counted by the bytes that they actually unpack.
  - Attachments hold to 32 MiB, however they arrive, and to a name regex.
  - Code holds to 100 000 characters.
  - TeX rendering has expansion and size limits.
  - A testcase preview reads only the first 64 KiB.
- **Rendered output is escaped.** A whitelist sanitizes Markdown and strips raw
  HTML. Attachments display inline only for known-safe types. CSV exports
  defuse spreadsheet formulas.
- **The C++ reference opens only to administrators and to those that a contest
  allows.** The web server asks the API before it sends any file of the
  reference, and sends none when it cannot reach the API. The pages are
  `no-store`, so none outlives the permission in a cache. The build strips
  every script when it unpacks the archive, and stops if a page still has one.
- **Storage is path-safe.** The API resolves blob keys and checks their prefix
  against `DATA_DIR`. Testdata and cache names are content hashes.
- **Judging is exclusive.** A claim is a conditional update, and only the judge
  that holds the claim writes a result. The sweeper queues stale claims again.
- **The judge host is privilege-separated.** The container drops to an
  unprivileged uid with no capabilities and no-new-privileges, under a pinned
  seccomp profile. Submissions run as an unprivileged uid inside their user
  namespaces.

## Reportable Findings and Severity Context

- **Critical:**
  - a sandbox escape or break of jail containment
  - compromise of a judge token, which would allow queue poisoning or testdata
    theft
  - authentication bypass or privilege escalation to administrator
- **High:**
  - leakage of testdata or expected answers to a non-editor
  - stored cross-site scripting on a rendered Markdown surface
  - a scoreboard integrity break (freeze bypass, variant spoofing, hidden
    participant rows shown)
  - access to another user's submissions or code beyond the access rules
- **Medium:**
  - rate-limit bypass that enables credential stuffing at scale
  - denial of service within the documented limits
  - session fixation or cookie handling flaws
  - an open redirect beyond the same-site `?next=` sanitizing
- **Low:**
  - verbose error information beyond the documented messages
  - header gaps beyond the documented set

Reachability matters, so prefer findings that a contestant can reach.
Administrator-only surfaces remain reportable, because an administrator account
can be compromised. SameSite=Lax and the gateway's origin check are
mitigations, not guarantees.

## Out of Scope and Exclusions

- The operator's reverse-proxy and TLS configuration outside this repository.
  The README states the requirements. A misconfigured `TRUSTED_PROXIES` is an
  operator risk, not a code finding.
- The operational state of any live instance, including the demo site. This
  policy covers the code.
- Third-party dependency advisories. Dependabot, Renovate and CI manage them,
  and they are not reportable findings here.

## Known Limitations and Compensating Controls

- The events exchange is best effort. Events only ever repeat or hint at what
  the database holds, so a broker outage degrades the pages that watch
  submissions, never integrity.
- A site with a certificate made on the server gives its certificate authority
  to visitors over plain HTTP (`/trust` and `/yato-ca.crt`). A browser that
  does not trust the site yet can get it in no other way. Whoever controls the
  network at that moment could give them another one. To compare, `yato status`
  prints the SHA-256 of the real one.

  A computer that trusts the authority accepts every certificate that it signs,
  for any site. The key of the authority never leaves Caddy's `caddy_data`
  volume. Thus that volume and its backups are as sensitive as
  `.env.production`.
- Several machines may share the judge's cache. The judge checks each entry by
  SHA-256 before its atomic rename, and the cache is never authoritative.
- Containment dependencies are pinned: nsjail at a pinned commit, testlib.h at
  a pinned version, and `judge/seccomp.json` regenerated from a pinned profile
  with a checksum. `check-seccomp.sh` checks that the profile suffices and that
  it is not unconfined. `judge-selftest.sh` checks it too.
- The C++ reference is a third party's archive, committed unchanged. The build
  refuses a file whose SHA-256 is not the one in
  `apps/web/scripts/unpack-cppreference.ts`.
- A profile picture URL is user-set and rendered client-side, so a third party
  can learn that someone viewed a profile. The server itself requests nothing.
- Coverage floors ratchet upward (86/85/83/88 for the node side, 88% lines for
  the judge). Pure wiring files are excluded from coverage (`codecov.yml`).
