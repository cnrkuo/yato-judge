# Mapping the system

## Intent

What runs where, and how the pieces talk to each other. An operator or a teacher troubleshooting a stuck site needs this map, and anyone extending the code orients with it first.

## Design decisions

**TLS ends in a container you can leave out.** `compose.prod.yaml` defines `caddy` behind the `caddy` profile, so it stays stopped unless `COMPOSE_PROFILES=caddy` asks for it. Host networking lets it bind port 80 and 443 on the server itself and reach the web app over loopback, so no other service changes how it is reached. Its configuration is `caddy/Caddyfile`, mounted read-only, and `caddy/certs`, holding only the certificate and key the installer copies there, mounted read-only at `/certs`; the container's own state stays in the `caddy_data` and `caddy_config` volumes. The installer's `--tls auto`, `--tls files` and `--tls internal` modes are what select the profile. Past the proxy nothing changes: it hands the request to the web server, which remains the browser's only API client.

**The web server is the browser's only API client.** Browsers never call the API directly. Every call from a page travels through the web server's `/rpc` gateway, which attaches the session token from an http-only cookie on the server side. A script injected into a page cannot read the token, and the API never faces the public internet, needs no cookie handling, and runs no CORS. In production the API binds to loopback or an internal Docker network.

**One contract package types both sides of every call.** `packages/contract` is the single source of truth for the HTTP API: ArkType schemas validate inputs at runtime, and oRPC derives the TypeScript types from them. The web client is generated from the same contract, so a renamed field or a changed limit becomes a compile error on the caller instead of a surprise in production. Runtime validation also catches what types cannot: multipart uploads deliver every field as a string, and the contract parses those into ids.

**Every procedure is a POST under the contract's namespace.** Each procedure appears as `POST /<namespace>/<name>`. That uniformity lets the `/rpc` gateway block the `auth/*`, `judge/*` and upload procedures by prefix, and lets the Go judge speak the same protocol with plain JSON POSTs and a bearer token.

**Database writes travel through a queue instead of a request.** A submission request reserves an id from the database sequence, publishes a write command to RabbitMQ, and answers at once. A consumer applies the insert at a rate the database can hold, then queues the submission for judging. Publisher confirms mean that "accepted" answers "persisted". A burst of submissions at contest start becomes a backlog rather than a spike of transactions, and a database that blips delays writes instead of losing them. Every command is idempotent, so a redelivery changes nothing.

**Judge results travel through the same write queue.** `judge.report` only publishes, and the consumer computes the verdict and score and writes the result. By the time the report call returns, the result is durable and the judge moves on to its next task. The consumer writes a result only while that judge holds the claim, so a stale report from a timed-out or rejudged submission is dropped instead of corrupting the row.

**Live events are best effort on a topic exchange.** The events exchange keeps nothing: an announcement reaches whichever API instances are subscribed at that moment and is gone. Pages watching a submission pair the events with a periodic re-read of the database, so a broker restart costs hints, never state. An event may only ever repeat or hint at what the database holds.

**The database stays the only truth about submissions.** Every snapshot a watching page receives is a fresh read of the stored submission, with the same access rules a normal page load applies. The testcases of a run in flight are remembered in each instance's memory and forgotten after 15 minutes of silence. Where memory and database disagree, the database wins.

**Judge machines authenticate with their own tokens.** Each judge has a row in `judges` holding the SHA-256 of its token, and the judge protocol authenticates with that bearer token, not a user session. The admin page creates the token once and shows the plaintext a single time. An administrator can disable or delete a judge to cut a machine off at once, and a leaked database backup still yields no usable token.

**The API believes forwarded addresses only from the web server.** The web server shares `PROXY_SECRET` with the API and sends it alongside the visitor's `X-Forwarded-For`. The API compares the secret in constant time, and without it believes forwarded headers only from a loopback peer. Everyone else, the judges included, is taken at their own address. Login limits and IP restrictions therefore cannot be spoofed by a client claiming a lab address in a header.

**Sessions store a hash of the bearer token.** The `sessions` table keys rows by the SHA-256 of the token. The token itself, 32 random bytes, is never stored. A database leak hands out no usable sessions, and resolving a token is a direct lookup by hash.

## API walkthrough

### Serving pages and forwarding calls

**`apps/web/app/server.ts`** wires the Hono middleware stack around the React Router app. The order is deliberate: `withClientAddress` runs first, so every API call that follows carries the visitor's address, including the body limiter's own refusals. `securityHeaders` wraps everything, `limitRequestBodies` caps bodies before any handler sees them, and a small rewrite turns `http:` asset URLs into `https:` when the visitor arrived over TLS, so React Router's origin check passes behind the proxy.

**`withClientAddress`** resolves the visitor's address once per request and remembers it for the rest of that request. It walks `X-Forwarded-For` from the right, skips the hops named in `TRUSTED_PROXIES` plus loopback by default, and takes the first untrusted hop as the visitor. A private address alone proves nothing, which is why the walk needs a trust list.

**`limitRequestBodies`** caps each request body before any handler runs, because bodies are buffered in memory. It trusts a declared `Content-Length` when the request sends one and counts chunks otherwise, and refuses at the limit with 413. Pages get a text error, `/rpc` calls get JSON, ordinary procedures hold to 2 MiB, and only administrators uploading to a problem editor reach `MAX_UPLOAD_MB`.

**`securityHeaders`** sets the headers that keep the site unframeable and un-sniffed: `X-Frame-Options: DENY`, `nosniff`, and a strict referrer policy. It also sends the `Content-Security-Policy`: scripts may come from this origin or carry a per-request nonce, which the middleware makes and `entry.server.tsx` hands to React Router so its inline bootstrap scripts carry it. The policy allows `'wasm-unsafe-eval'` (the code editor's Shiki highlighter compiles WebAssembly), a same-origin `worker-src` (Monaco's worker), and `'unsafe-inline'` for styles only, because Monaco writes style elements at run time. Under `pnpm dev` only `frame-ancestors` is sent, since Vite injects inline scripts without a nonce.

**`serveReference`** serves the C++ reference under `/reference`, the offline copy of cppreference that a contest may open to its participants. The book is not in the public folder, which anyone can read. For each file the middleware asks the API, through `contest.checkReferenceAccess`, whether this visitor may read it now, and sends it only then. Pages carry `no-store`, so none is left in a browser's cache when the contest ends, while styles and images may stay for a day. Whatever it does not send passes on to the `cpp-reference.tsx` route, which leads a guest to the login page and back, says why the book is closed, or shows Not found.

**`apps/web/scripts/unpack-cppreference.ts`** prepares the book. The archive is committed in `apps/web/cppreference/`, so no build depends on cppreference's server. Building the web image, or starting `pnpm dev`, checks the archive's SHA-256, removes every script from its pages, names the licence on each, and stores the files compressed, the way browsers receive them.

**The `/rpc` gateway** forwards same-origin browser calls to the API. It refuses `auth/*`, `judge/*` and the upload procedures, along with malformed names, so a browser can never reach the judge protocol or register through the gateway. An origin check against the Host header stands as defence in depth on top of the cookie's SameSite=Lax. The gateway attaches the token from the http-only cookie, forwards the server-resolved client address rather than anything the browser sent, passes on the first 512 characters of the browser's `User-Agent`, and streams responses through, so a browser leaving the page ends event streams like `submission.watch` with it.

**The `api` client** is the one typed client every loader and page uses. Server-side it calls the NestJS API directly with the bearer token, the forwarded address and the visitor's `User-Agent`, cut the same way. Browser-side it calls the same-origin `/rpc` gateway. TanStack Query keys derive from the procedure path and input, so data a loader prefetched on the server is found in the browser without a second fetch.

**The session cookie functions** `getToken`, `startSession` and `endSession` in `apps/web/app/lib/session.server.ts` own the `yato_session` cookie: http-only, SameSite=Lax, a 30-day max age, signed with `SESSION_SECRET`, and `secure` when `COOKIE_SECURE` says so. The cookie holds only the API bearer token, and the API never sees the cookie itself.

### Handling an API request

**`AuthGuard`** is the global NestJS guard that resolves the bearer token into an Actor, and it never rejects. An unknown or expired token resolves to the guest, and so does a session used from a disallowed address while the IP restriction is on. A session that does count has its use recorded in the `sessions` table, at most every five minutes, and a failed write never fails the request. Every service method then decides what that actor may do, so authorization sits beside the rule it enforces.

**`clientAddressOf`** decides which address a request carries. It believes `X-Forwarded-For` only from the web server, proven by the shared `PROXY_SECRET` header compared in constant time, or from a loopback peer when no secret is set. Everyone else is taken at their own address. Rate-limit keys derive from that address: an IPv4 address stands alone, and an IPv6 address is keyed by its /64 network, because a single host is often handed a whole /64 and could otherwise take a fresh address for every try.

**The controllers** implement the contract's procedures and nothing else. `@orpc/nest` maps each procedure to `POST /<namespace>/<name>`, and a controller body delegates to a service in one line.

**The services** hold the business rules and the authorization. They raise `DomainError` subclasses that carry the contract's error codes, and the oRPC interceptor turns those into the typed errors the client receives.

**The repositories** hold the Drizzle queries. The interesting SQL lives here: a user's submission slot is taken by one locked `UPDATE ... RETURNING`, so two requests at once cannot both pass a rate limit, and a judge's claim is a conditional update that succeeds only while nobody else holds the submission. The rate-limit counts are decided and added in one transaction that first takes the advisory lock of each key it touches, in key order, so that across all instances, parallel attempts on one key cannot all pass its limit while attempts on other keys go on. Clearing counts and sweeping expired counts take a separate lock alone, so neither falls between an admission's read and its write, and an attempt already refused before in its window is refused with one read, without a lock or a write. Windows are timed by the database's clock, not the API host's, so API instances whose clocks disagree share one notion of when a window ends.

**`orpcConfig`** installs the interceptor that translates service-layer `DomainError`s into the contract's typed errors, and logs anything unexpected before it becomes a 500. Streaming procedures wrap their errors as well, since a stream has already answered 200 when something fails halfway.

### Moving work and events between processes

**`MessageBroker`** is the thin wrapper around RabbitMQ. `publish` resolves only after the broker confirms the message as persisted, so callers may treat a resolved publish as durable. `consume` runs a handler on a channel of its own with a prefetch bound, retries a failing handler once, and then dead-letters the message. The connection recovers by itself and recreates the topology, consumers and subscriptions after every reconnect, and the API starts even while the broker is down and catches up once it is reachable.

**`Queue.WRITES`** carries the database writes that arrive in bursts: submission inserts and judge results. It is durable, and it dead-letters to `yato.dead` instead of letting a message vanish.

**`Queue.JUDGE`** carries one message per submission waiting for a judge. The messages are hints. The claim in the database decides who judges, so a duplicate or outdated message is skipped rather than judged twice.

**`Queue.DEAD`** keeps the write commands whose handler failed twice, for inspection after the fact.

**`EVENTS_EXCHANGE`** is the non-durable topic exchange for things happening right now: a testcase was judged, a verdict changed, a task was queued. Every API instance subscribes through an exclusive queue of its own, so every instance hears every event.

**`JudgeQueue`** holds the doorbells of the `/judge/fetch` requests the API is holding open. `push` queues a submission and announces it on the events exchange with the submission's language in the routing key, and every instance wakes the fetches it holds for judges that can run that language. A fetch listens before it looks, so a task queued in between still rings. Announcements are only a speedup, because a waiting fetch re-checks the queue every few seconds in case one was dropped.

**`WriteQueueConsumer`** is the one place where submissions and judge results hit the database. It consumes `yato.writes` with `DB_WRITE_CONCURRENCY` unacknowledged commands at a time, inserts each submission under its reserved id, pushes it to the judge queue only once the row exists, and records judge reports through the result service.

**`SubmissionEvents`** relays live events about one submission to the pages watching it. Whichever instance learns something announces it on the exchange, and each instance passes it on to the streams it serves. Each instance also remembers the testcases of a run in flight, so a viewer who arrives halfway sees the finished testcases. That memory is dropped after 15 minutes without an update.

### Speaking the judge protocol

**`judge.fetch`** hands out work. It marks the judge seen together with the languages its toolchain probe found, then claims the next queued submission that judge can run, holding the request open for up to 30 seconds while the queue stays empty. A task in a language the judge cannot run goes back to the end of the queue and is announced for judges that have the toolchain, so a fleet can mix machines with different compilers. An interactive problem follows the same rule from the other side: a judge announces the features it can run with its fetch, and an interactive submission is handed only to one that announced `interactive`, so an older judge never runs an interactor as a checker. A judge that hangs up mid-claim gets its task handed back at once instead of waiting for the claim to expire.

**`judge.testdata`** serves one testcase file of a submission the judge holds: only the judge whose claim is still JUDGING may ask, and only for testcases of that submission's problem. The judge downloads to a temporary file, verifies the SHA-256, and renames the file into its cache, so a cache entry is never truncated or wrong and several judges can share one cache volume. Judge and API ship together in one release bundle, so the procedure takes the submission id with no compatibility path for older judges.

**`judge.progress`** announces one finished testcase to whoever watches the submission. Only the judge currently holding the claim is listened to, and a judge whose progress call fails once stops announcing rather than slowing the run down. Nothing is stored. The report remains the result.

**`judge.report`** queues the judge's results on the write queue and returns once they are durable. The judge is then free to fetch its next task.

**`JudgeSweeper`** keeps the queue and the database in agreement every 30 seconds. A submission still judging after `JUDGE_TIMEOUT_SEC` has lost its judge and goes back to waiting. When the judge queue is empty yet submissions are still waiting, their tasks were lost, and the sweeper queues them again.

**`BundledJudge`** registers the judge that ships with the deployment. `BUNDLED_JUDGE_TOKEN` in the environment creates or re-keys the `bundled` judge at boot, so the compose judge container logs in without anyone creating it in the admin UI first.

**`api.Client`** is the daemon's side of the protocol: JSON POSTs with the judge's bearer token. Its timeouts are tuned so that a long poll's silence is never mistaken for a failure, and a response read that stalls on a slow disk does not count as the API going quiet.

### Storing state

**The Drizzle schema** defines every PostgreSQL table: users, sessions, problems, testcases, attachments, submissions, contests and their join tables, judges, boards and theirs, the rate-limit counts, and the single-row site settings. Two details carry design weight. A submission id is reserved from the sequence before the write queue inserts the row, and timestamps come from the application's clock, with the database default only a fallback for hand-written rows. Rate-limit windows are the exception: they are timed by the database's clock.

**`StorageService`** keeps blobs on the local filesystem under `DATA_DIR`, keyed by relative paths such as `problems/12/testdata/<sha256>`. Testdata is content-addressed, so an upload never overwrites bytes a judge may still be downloading. Callers ask it for only the first bytes of a file, which is what the testcase previews show.

**The `sessions` table** maps the SHA-256 of a bearer token to its user and expiry. Rows cascade with their user, expired rows are swept opportunistically whenever a login opens a session, and the token itself is never stored. Each row also carries a random public `id`, which names the session in Settings where its token hash must not go.

**Each session records where it was last used from:** the address, the browser and system names, and the time. The record is made at sign-in and renewed on use once it is five minutes old, so a busy session costs one small write every five minutes rather than one per request. Only names parsed from the `User-Agent` are kept, never the header itself, and nothing trusts them, because a client can send any header it likes. A session opened before these columns existed holds nulls until its next use.