# Operating the instance

## Intent

The life of a running installation: deploying, upgrading, backing up, and the first commands to reach when submissions stall or a judge goes offline. Operators run these, and teachers diagnosing their own site need them too.

## Design decisions

**One script runs the whole deployment.** `docker/prod.sh` generates the secrets on a first run, builds or pulls the images, starts the stack with `--wait`, prints the port, and reminds you that the first account registered becomes the site owner. `--no-build` skips the build step for machines that only run released images.

**Secrets are generated once and kept.** The script writes `.env.production` with owner-only permissions from random bytes, and it refuses to write new secrets over an existing database volume, because a volume initialized with old passwords cannot be opened by new ones. Every later run reuses the file, and older files missing `PROXY_SECRET` get it backfilled.

**Migrations run when the API starts.** The database module waits for PostgreSQL for up to `DATABASE_WAIT_SEC`, applies the bundled migrations, logs that they are up to date, and only then serves. An upgrade that changes the schema migrates at startup, which is why the upgrade instructions say to back up the database first.

**Upgrades reuse the same directory.** Back up the database, unpack the new bundle in the same place, keep `.env.production`, and run `sh yato/docker/prod.sh` again. The compose file then runs the new tag.

**Releases ship tested images.** The release workflow builds the stack, runs it through a full-stack test, packages exactly the images that test passed, smoke-runs the packaged bundle as a fresh server would, and only then publishes. A version that was never run is never shipped.

**The web server is the only public surface.** The web container binds to `WEB_BIND`, loopback by default, and the reverse proxy talks to it alone. The API binds to loopback or an internal network, the judge sits on an internal network with no egress, and PostgreSQL and RabbitMQ are never published.

**Stuck submissions re-queue themselves.** The sweeper puts a submission that stayed JUDGING past `JUDGE_TIMEOUT_SEC` back to waiting, and it re-queues waiting submissions whose queue messages were lost while the judge queue is empty. Submissions that stay in Q mean no judge is connected, and the admin page says so.

**Rate-limit counts live in the database.** Login, registration, password-change and contest-password counts are kept in the `rate_limits` table, so every API instance shares them and a restart keeps them. The API deletes counts whose window ended every ten minutes. Letting a locked-out administrator back in is an action on the admin pages, not a restart.

**A backup covers three things.** The PostgreSQL volume, the `DATA_DIR` blobs, and `.env.production`. Everything else rebuilds: the judge's cache re-downloads by content hash, and the queues' lost work returns through the sweeper.

**Health checks gate the startup.** PostgreSQL answers `pg_isready`, the API answers an authenticated probe, the web server answers `/`, and the judge self-tests its sandbox before accepting work. `prod.sh` waits for all of them, so a failed start is visible immediately instead of at the first student.

## API walkthrough

### Deploying and upgrading

**`docker/prod.sh`** runs the whole deployment on a first run: it generates the secrets, brings the stack up with `--wait`, prints the published port, and notes that the first registered account becomes the owner. On later runs it reuses everything and only rebuilds or re-pulls what changed.

**`.env.production`** holds the generated secrets and the tunables: the database and queue passwords, the session secret, the proxy secret, the judge token, the bind addresses and ports, the site name and timezone, and `COOKIE_SECURE`. Keep a copy beside your database backups.

**`DatabaseModule`** waits for PostgreSQL, applies the migrations in `apps/api/migrations`, and hands the ready database to the rest of the API. The wait covers containers that start in order without being ready, up to `DATABASE_WAIT_SEC`, 60 seconds by default.

**An upgrade reruns the script in place.** The bundle's compose file carries the new image tag, so the same directory moves from the old version to the new one with one command, secrets untouched.

### Backing up and restoring

**The PostgreSQL volume** holds every account, problem, testcase, submission, contest and board, plus the sessions and site settings. It is the site's memory.

**`DATA_DIR`** holds the problem blobs: testdata and attachments under `problems/<id>`. A restore without it leaves problems whose testdata and attachments are gone, so back it up with the database.

**The judge's cache rebuilds itself.** Cache entries are content-addressed and re-download from the API on a miss, so a lost cache costs judging time and never correctness.

**Queues hold work in flight.** RabbitMQ's durable queues survive a broker restart, and submissions whose queue messages were lost come back through the sweeper, which makes the queue volume the least critical piece to back up.

### Troubleshooting a stuck site

**`docker compose ps`** shows the state of all five services, and `docker compose logs api` or `logs judge` explains a failure. The judge also writes its log to a file when its config names a log directory, rotated and kept.

**`JUDGE_TIMEOUT_SEC`** bounds a claim's life, 600 seconds by default. A submission still JUDGING past it goes back to waiting automatically, so a dead judge delays work instead of swallowing it.

**The admin page shows each judge's status**: online means a fetch touched it within thirty seconds, and the row lists its languages and last sighting. An offline judge means submissions stay in Q.

**Rate-limit counts are cleared from the admin pages.** An administrator chooses "Clear rate limits" on an account's admin page, and may clear only their own account or one ranked below. The site owner chooses "Clear all rate limits" on the admin page to clear every count. Restarting the api no longer clears them: they live in the `rate_limits` table. A site owner locked out of the site entirely clears every count from the database with `docker compose -f compose.prod.yaml --env-file .env.production exec postgres psql -U yato -d yato -c 'TRUNCATE rate_limits'`.

### Releasing a version

**Pushing a version tag starts the release workflow.** CI runs the linters, typechecks, unit tests, compose validation, judge coverage and a full-stack test on a fresh runner, and exports the images that passed.

**The release job runs the bundle like a server.** It strips the build sections from the compose file, packs the bundle with `prod.sh` and the seccomp profile, unpacks it on a fresh runner, runs the deployment, and asserts that five services come up before anything is published.

**Only tested images get published.** The workflow pushes exactly the images CI stack-tested, tags them with the version, and moves `latest` only to the highest version. The GitHub release carries the bundle and the upgrade instructions.