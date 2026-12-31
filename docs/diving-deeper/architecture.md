# Mapping the system

## Intent

This page describes what runs where, and how the parts talk to each other. An operator or a teacher who troubleshoots a stuck site needs this map. A person who extends the code reads it first.

## Design decisions

**TLS ends in an optional container.** `compose.prod.yaml` defines `caddy` behind the `caddy` profile. The container runs only when `COMPOSE_PROFILES=caddy` enables that profile. The installer's `--tls auto`, `--tls files` and `--tls internal` modes select the profile.

With host networking, Caddy binds ports 80 and 443 on the server itself and reaches the web app through loopback. Thus the way to reach the other services does not change. Caddy forwards each request to the web server, which remains the browser's only API client.

The container mounts its configuration, `caddy/Caddyfile`, as read-only. It also mounts `caddy/certs` as read-only at `/certs`. That directory holds only the certificate and the key that the installer copies there. The container's own state stays in the `caddy_data` and `caddy_config` volumes.

**The web server is the browser's only API client.** Browsers never call the API directly. Every call from a page goes through the web server's `/rpc` gateway. On the server side, the gateway attaches the session token from an http-only cookie, so a script injected into a page cannot read the token. The API never faces the public internet, needs no cookie handling, and runs no CORS. In production, the API binds to loopback or to an internal Docker network.

**One contract package defines the types on both sides of every call.** `packages/contract` is the single source of truth for the HTTP API. ArkType schemas check inputs at runtime, and oRPC derives the TypeScript types from them. The web client comes from the same contract, so a renamed field or a changed limit becomes a compile error for the caller. It does not become a surprise in production. The runtime checks also catch what types cannot: multipart uploads deliver every field as a string, and the contract parses those strings into ids.

**The browser gets the contract's types, not its schemas.** ArkType builds every schema when it loads. On a weak computer or a phone, that takes longer than everything else a page does at its start. The API validates each request, so the browser does not have to. Its client uses `routes`, which is the contract without the schemas. Browser code can import the enums, the limits, `routes` and the plain helpers from `@yato/contract`.

**A page loads only what the reader uses.** The code editor, Monaco, is about one megabyte. A page shows a plain textarea first, and loads the editor when the reader scrolls near it. The column menu of a table and its page-size box also load on their first use.

When the pointer reaches a link, the browser fetches the scripts of the page behind it (`usePagePreload`), so that they are there at the click. It does not fetch the data of that page.

The web build guards this rule. It fails when a page that a whole class opens loads ArkType or another heavy library (`lightPages` in `apps/web/vite.config.ts`).

**Every procedure is a POST under the contract's namespace.** Each procedure appears as `POST /<namespace>/<name>`. Because of this uniform shape, the `/rpc` gateway can block the `auth/*`, `judge/*` and upload procedures by prefix. The Go judge can use the same protocol, with plain JSON POSTs and a bearer token.

**Database writes go through a queue, not through a request.** A submission request reserves an id from the database sequence and publishes a write command to RabbitMQ. It answers as soon as the broker acknowledges the command as persistent. A consumer then inserts the submission at a rate that the database can hold, and queues it for judging.

A burst of submissions at the start of a contest thus becomes a backlog, not a spike of transactions. A short database failure delays the writes instead of losing them. Every command is idempotent, so a second delivery changes nothing.

**Judge results travel through the same write queue.** `judge.report` only publishes the results. The consumer computes the verdict and the score, and writes the result. When the report call returns, the result is durable, and the judge continues with its next task. The consumer writes a result only while that judge holds the claim. Thus it drops an old report for a submission that timed out or that an administrator rejudged, and the row stays intact.

**Live events are best effort on a topic exchange.** The events exchange keeps nothing. An announcement reaches only the API instances that are subscribed at that moment. Pages that watch a submission combine the events with a periodic read of the database. Thus a broker restart costs hints, never state. An event may only repeat or hint at what the database holds.

**The database stays the only truth about submissions.** Every snapshot that a page receives is a fresh read of the stored submission, with the same access rules as a normal page load. Each API instance remembers the testcases of a current run in memory, and forgets them after 15 minutes of silence. If the memory and the database disagree, the database wins.

**Judge machines authenticate with their own tokens.** Each judge has a row in `judges` that holds the SHA-256 of its token. The judge protocol authenticates with that bearer token, not with a user session. The admin page creates the token and shows its plaintext only once. An administrator can disable or delete a judge to block a machine immediately. Even a leaked database backup yields no usable token.

**The API trusts forwarded addresses only from the web server.** The web server shares `PROXY_SECRET` with the API and sends it with the visitor's `X-Forwarded-For`. The API compares the secret in constant time. If no secret is set, the API trusts forwarded headers only from a loopback peer. For everyone else, including the judges, the API uses their own address. Thus a client cannot claim a lab address in a header to avoid login limits or IP restrictions.

**Sessions store a hash of the bearer token.** The `sessions` table uses the SHA-256 of the token as the key of each row. The table never stores the token itself, which is 32 random bytes. Thus a database leak yields no usable sessions. The API resolves a token with a direct lookup by hash.

## API walkthrough

### Serving pages and forwarding calls

**`apps/web/app/server.ts`** connects the Hono middleware stack around the React Router app. The order is deliberate:

- `withClientAddress` runs first. Thus every later API call carries the visitor's address, including the call that the body limiter makes.
- `securityHeaders` wraps everything after it.
- `limitRequestBodies` limits bodies before any handler sees them.
- A small rewrite changes the request's `http:` URL to `https:` when a trusted proxy reports that the visitor used TLS. Thus React Router's origin check passes behind the proxy.

**`withClientAddress`** resolves the visitor's address once per request and remembers it for the rest of that request. It reads `X-Forwarded-For` from the right and skips the trusted proxies. The first untrusted hop is the visitor. By default, the trusted proxies are loopback and, when the web port is published on loopback only, the Docker gateway. `TRUSTED_PROXIES` replaces this default. A private address alone proves nothing, so the middleware needs a list of trusted proxies.

**`limitRequestBodies`** limits each request body before any handler runs, because the server buffers bodies in memory. It trusts a declared `Content-Length` when the request sends one, and counts chunks otherwise. It refuses a body over the limit with 413. The answer is JSON for `/rpc` calls, and a text in the visitor's language for pages. The usual limit is 2 MiB. Only administrators who upload in the problem editor or on the import page reach `MAX_UPLOAD_MB`.

**`securityHeaders`** sets the headers that prevent framing and content-type sniffing: `X-Frame-Options: DENY`, `nosniff` and a strict referrer policy. It also sends the `Content-Security-Policy`. Scripts may come from this origin or carry a per-request nonce. The middleware makes the nonce, and `entry.server.tsx` gives it to React Router, so that the inline bootstrap scripts carry it.

The policy also allows:

- `'wasm-unsafe-eval'`, because the code editor's Shiki highlighter compiles WebAssembly
- a same-origin `worker-src`, for Monaco's worker
- `'unsafe-inline'` for styles only, because Monaco writes style elements at run time

Under `pnpm dev`, the middleware sends only `frame-ancestors`, because Vite injects inline scripts without a nonce.

**`precompress`** in `apps/web/react-router.config.ts` compresses the static files at the end of the build. It writes a Brotli copy and a gzip copy next to each script, style sheet and similar file. The server sends the copy that the browser accepts, and spends no time on compression. The name of each file under `/assets` contains a hash of its content. Thus browsers keep these files for a year and do not ask for them again (`keepForever`).

**`serveReference`** serves the C++ reference under `/reference`. This is the offline copy of cppreference that a contest may open to its participants. The copy is not in the public folder, because anyone can read that folder. For each file, the middleware asks the API, through `contest.checkReferenceAccess`, if this visitor may read it now. It sends the file only if the answer is yes.

Pages carry `no-store`, so no page is left in a browser's cache when the contest ends. Styles and images may stay for a day. The `cpp-reference.tsx` route handles every request that the middleware does not answer. It leads a guest to the login page and back, says why the reference is closed, or shows Not found.

**`apps/web/scripts/unpack-cppreference.ts`** prepares the reference. The archive is committed in `apps/web/cppreference/`, so no build depends on cppreference's server. A build of the web image, or the start of `pnpm dev`, does these steps:

1. Check the archive's SHA-256.
2. Strip every script from its pages.
3. Name the licence on each page.
4. Store the files compressed, as browsers receive them.

**The `/rpc` gateway** forwards same-origin browser calls to the API. It refuses `auth/*`, `judge/*`, the upload procedures and malformed names. Thus a browser can never reach the judge protocol or register through the gateway. An origin check against the Host header adds defence in depth to the cookie's SameSite=Lax.

The gateway attaches the token from the http-only cookie. It forwards the client address that the server resolved, not anything that the browser sent. It also forwards the first 512 characters of the browser's `User-Agent`. It streams responses through, so event streams such as `submission.watch` end when the browser leaves the page.

**The `api` client** is the one typed client that every loader and page uses. On the server, it calls the NestJS API directly with the bearer token, the forwarded address and the visitor's `User-Agent`, cut to the same length. In the browser, it calls the same-origin `/rpc` gateway. TanStack Query keys derive from the procedure path and the input. Thus the browser finds the data that a loader prefetched on the server, without a second fetch.

**The error page** in `apps/web/app/components/error-page.tsx` takes the place of a page that fails. The `error-boundary.tsx` route contains every page and catches its errors, so the site's header and footer stay. The `not-found.tsx` route answers each address that no other route has with 404. If the API does not answer, the site does not know the visitor. The header then shows no account and no login link.

The error page names the problem and the next step. The statuses 403, 404, 409, 413, 429 and 500 have a page of their own, with the [http.cat](https://http.cat/) picture for the status. The site has copies of these pictures, because a school network often has no internet. Two more pages are for errors that only the browser knows. One is for a server that does not answer, and one is for all other errors.

**`problemDetails`** and `entry.server.tsx` answer each error that has no page with problem details. This is the JSON format of [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html), with the content type `application/problem+json`. The answer contains the status and its official name, and the reason if the API gave one. An answer with 405 names the permitted methods in `Allow`. A method that no page takes gets 501. Page data and the answers to `/rpc` calls keep their own formats, because the scripts of the site read them.

**The session cookie functions** `getToken`, `startSession` and `endSession` in `apps/web/app/lib/session.server.ts` own the `yato_session` cookie. The cookie is http-only and SameSite=Lax, with a maximum age of 30 days. `SESSION_SECRET` signs it, and `COOKIE_SECURE` decides if it is `secure`. The cookie holds only the API bearer token, and the API never sees the cookie itself.

### Handling an API request

**`AuthGuard`** is the global NestJS guard that resolves the bearer token into an Actor. It never rejects. An unknown or expired token resolves to the guest. While the IP restriction is on, a session from a disallowed address also resolves to the guest.

The guard records the use of a valid session in the `sessions` table, at most every five minutes. A failed write never fails the request. Every service method then decides what that actor may do, so the authorization is next to the rule that it enforces.

**`clientAddressOf`** decides which address a request carries. It trusts `X-Forwarded-For` only from the web server. The shared `PROXY_SECRET` header, compared in constant time, proves that a request comes from the web server. If no secret is set, a loopback peer is sufficient. For everyone else, the function uses their own address.

The rate-limit keys derive from that address. An IPv4 address is its own key. An IPv6 address is keyed by its /64 network, because a single host often has a whole /64. It could otherwise take a fresh address for every try.

**The controllers** implement the contract's procedures and nothing else. `@orpc/nest` maps each procedure to `POST /<namespace>/<name>`. The body of a controller calls a service in one line.

**The services** hold the business rules and the authorization. They throw subclasses of `DomainError` that carry the contract's error codes. The oRPC interceptor changes those into the typed errors that the client receives.

**The repositories** hold the Drizzle queries. The interesting SQL is here:

- **Submission counts.** The lists and the scoreboards count submissions from the index `submissions_outcome_idx`. Thus PostgreSQL does not read the rows themselves, which hold the code.
- **Submission slots.** One locked `UPDATE ... RETURNING` takes a user's submission slot, so two requests at once cannot both pass a rate limit.
- **Claims.** A judge's claim is a conditional update that succeeds only while nobody else holds the submission.
- **Rate-limit counts.** One transaction decides on an attempt and adds it to the counts. It first takes the advisory lock of each key that it touches, in key order. Thus parallel attempts on one key cannot all pass its limit, across all instances, while attempts on other keys continue.
- **Cleanup.** The code that clears counts and the code that sweeps expired counts take a separate lock alone. Thus neither runs between the read and the write of an attempt.
- **Repeated refusals.** If an attempt was already refused in its window, the next one is refused with one read, without a lock or a write.
- **Windows.** The database's clock times the windows, not the clock of the API host. Thus API instances whose clocks disagree share one end for each window.

**`orpcConfig`** installs the interceptor that changes a `DomainError` from the services into one of the contract's typed errors. It logs anything unexpected before it becomes a 500. Streaming procedures also wrap their errors, because a stream already answered 200 when something fails halfway.

### Moving work and events between processes

**`MessageBroker`** is the thin wrapper around RabbitMQ. `publish` resolves only after the broker acknowledges the message as persistent, so callers may treat a resolved publish as durable. `consume` runs a handler on its own channel with a prefetch limit. It retries a failed handler once, and then it dead-letters the message.

The connection recovers by itself. After every reconnect, it creates the topology, the consumers and the subscriptions again. The API starts even while the broker is down, and it handles the waiting work when it can reach the broker.

**`Queue.WRITES`** carries the database writes that arrive in bursts: submission inserts and judge results. It is durable, and it dead-letters to `yato.dead` so that no message vanishes.

**`Queue.JUDGE`** carries one message per submission that waits for a judge. The messages are hints. The claim in the database decides who judges, so the API skips a duplicate or outdated message instead of giving it to a second judge.

**`Queue.DEAD`** keeps the write commands whose handler failed twice, so that you can inspect them later.

**`EVENTS_EXCHANGE`** is the non-durable topic exchange for current events, such as a judged testcase, a changed verdict or a queued task. Every API instance subscribes through its own exclusive queue, so every instance hears every event.

**`JudgeQueue`** tracks the `/judge/fetch` requests that the API holds open. `push` queues a submission and announces it on the events exchange, with the submission's language in the routing key. Every instance then wakes the fetches that it holds for judges that can run that language. A fetch listens before it looks at the queue, so it does not miss a task that arrives in between. The announcements only make this faster. A waiting fetch also checks the queue every few seconds, in case an announcement was lost.

**`WriteQueueConsumer`** is the one place where submissions and judge results reach the database. It consumes `yato.writes`, with `DB_WRITE_CONCURRENCY` unacknowledged commands at a time. It inserts each submission under its reserved id. It pushes the submission to the judge queue only after the row exists. It records judge reports through the result service.

**`SubmissionEvents`** relays live events about one submission to the pages that watch it. The instance that learns something announces it on the exchange, and each instance forwards it to the streams that it serves. Each instance also remembers the testcases of a current run. Thus a viewer who arrives halfway sees the finished testcases. The instance drops that memory after 15 minutes without an update.

### Speaking the judge protocol

**`judge.fetch`** gives work to a judge. It records that the site heard from the judge, and the languages that the judge's toolchain probe found. Then it claims the next queued submission that the judge can run. While the queue stays empty, it holds the request open for up to 30 seconds.

A task in a language that the judge cannot run goes back to the end of the queue. The API announces it again for judges that have the toolchain. Thus a site can mix machines with different compilers. Interactive problems follow the same rule from the other side. A judge announces the features that it can run with its fetch, and only a judge that announced `interactive` receives an interactive submission. Thus an older judge never runs an interactor as a checker.

If a judge disconnects in the middle of a claim, its task goes back immediately. The task does not wait for the claim to expire.

**`judge.testdata`** serves one testcase file of a submission that the judge holds. Only the judge whose claim is still JUDGING may ask, and only for testcases of that submission's problem. The judge downloads to a temporary file, checks the SHA-256, and renames the file into its cache. Thus a cache entry is never truncated or wrong, and several judges can share one cache volume. The judge and the API ship together in one release bundle. Thus the procedure takes the submission id, with no compatibility path for older judges.

**`judge.progress`** announces one finished testcase to whoever watches the submission. The API listens only to the judge that currently holds the claim. If one progress call fails, the judge stops the announcements, so that they do not slow the run. The API stores nothing. The report remains the result.

**`judge.report`** queues the judge's results on the write queue and returns when they are durable. The judge is then free to fetch its next task.

**`JudgeSweeper`** makes the queue and the database agree every 30 seconds. If a submission is still in judging after `JUDGE_TIMEOUT_SEC`, it lost its judge, and it goes back to the queue. If the judge queue is empty while submissions still wait, their tasks were lost, and the sweeper queues them again.

**`BundledJudge`** registers the judge that ships with the deployment. At boot, `BUNDLED_JUDGE_TOKEN` in the environment creates the `bundled` judge or replaces its key. Thus the compose judge container can log in, and nobody must first create the judge in the admin UI.

**`api.Client`** is the daemon's side of the protocol: JSON POSTs with the judge's bearer token. Its timeouts are longer than a long poll, so it never mistakes the silence of a poll for a failure. If a slow disk delays the read of a response, this does not count as silence from the API.

### Storing state

**The Drizzle schema** defines every PostgreSQL table:

- users and sessions
- problems, testcases and attachments
- submissions
- contests and boards, with their join tables
- judges
- the rate-limit counts
- the single-row site settings

Two details are important to the design. First, the API reserves a submission id from the sequence before the write queue inserts the row. Second, timestamps come from the application's clock. The database default is only a fallback for rows that someone writes by hand. Rate-limit windows are the exception, because the database's clock times them.

**`StorageService`** keeps files on the local filesystem under `DATA_DIR`. Their keys are relative paths such as `problems/12/testdata/<sha256>`. Testdata is content-addressed, so an upload never overwrites bytes that a judge may still download. Callers can ask it for only the first bytes of a file, and the testcase previews show these bytes.

**The `sessions` table** maps the SHA-256 of a bearer token to its user and its expiry time. It never stores the token itself. The rows of a deleted user disappear with that user. When a login opens a session, the API also deletes expired rows. Each row also carries a random public `id`. Settings names the session by this id, because the token hash must not go there.

**Each session records its last use:** the address, the browser name, the system name and the time. The API makes the record at sign-in and renews it on use after five minutes. Thus a busy session costs one small write every five minutes, not one per request.

The API keeps only the names that it parses from the `User-Agent`, never the header itself. Nothing trusts these names, because a client can send any header. A session older than these columns holds nulls until its next use.
