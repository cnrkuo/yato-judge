# Operating the instance

## Intent

The life of a running installation: deploying, upgrading, backing up, and the first commands to reach when submissions stall or a judge goes offline. Operators run these, and teachers diagnosing their own site need them too.

## Design decisions

**One script runs the whole deployment.** `docker/prod.sh` generates the secrets on a first run, builds or pulls the images, starts the stack with `--wait`, prints the port, and reminds you that the first account registered becomes the site owner. `--no-build` skips the build step for machines that only run released images, and `--env-only` writes the secrets and exits, which the installer uses before it asks anything.

**The installer is the front door.** `docker/install.sh` checks the system, installs Docker when it is missing, applies the kernel setting Ubuntu 24.04 needs, downloads and checks the newest bundle, unpacks it into `/opt/yato`, asks for the site name, who reaches the site and how HTTPS works, writes those answers into `.env.production` and `caddy/Caddyfile`, starts the stack and prints the last screen: the address, the first-owner reminder, the lab-machine check and, for `internal`, how to trust Caddy's authority. It edits only its own keys, so a re-run upgrades in place and keeps the generated secrets. With `--yes` and the question flags it runs unattended.

**Certificate files reload Caddy on their own.** In `files` mode the installer mounts the directory holding both files and their resolved targets. Certbot's `live/` files are links into `archive/`, so the mounted directory is `/etc/letsencrypt` and the renewal tools' new files appear inside the container. It writes `yato-tls-reload.path` and `yato-tls-reload.service`; a change to either file runs `caddy reload --force` in the container, so any renewal tool works without hooks.

**Secrets are generated once and kept.** The script writes `.env.production` with owner-only permissions from random bytes, and it refuses to write new secrets over an existing database volume, because a volume initialized with old passwords cannot be opened by new ones. Every later run reuses the file, and older files missing `PROXY_SECRET` get it backfilled.

**Migrations run when the API starts.** The database module waits for PostgreSQL for up to `DATABASE_WAIT_SEC`, applies the bundled migrations, logs that they are up to date, and only then serves. An upgrade that changes the schema migrates at startup, which is why the upgrade instructions say to back up the database first.

**Upgrades reuse the same directory.** Back up the database and run the installer again in the same directory: it keeps `.env.production`, and the bundle's compose file carries the new image tag. A directory you set up by hand still upgrades with `sh yato/docker/prod.sh`.

**Releases ship tested images.** The release workflow builds the stack, runs it through a full-stack test, packages exactly the images that test passed, smoke-runs the packaged bundle through its installer as a fresh server would, and only then publishes. A version that was never run is never shipped.

**The web server is the only public surface.** The web container binds to `WEB_BIND`, loopback by default, and the reverse proxy talks to it alone. The API binds to loopback or an internal network, the judge sits on an internal network with no egress, and PostgreSQL and RabbitMQ are never published.

**Caddy is part of the stack.** `compose.prod.yaml` carries a `caddy` service, off unless `COMPOSE_PROFILES=caddy` enables it. Host networking lets it bind 80 and 443 on the machine itself and reach the web container on loopback. It mounts `./caddy/Caddyfile` and `./caddy/certs` read-only, keeps its own `caddy_data` and `caddy_config` volumes, and takes `YATO_EAB_HMAC`, the key an ACME authority asks for at enrolment. The installer copies the certificate and key into `./caddy/certs`, where the Caddyfile names them at `/certs`.

**Stuck submissions re-queue themselves.** The sweeper puts a submission that stayed JUDGING past `JUDGE_TIMEOUT_SEC` back to waiting, and it re-queues waiting submissions whose queue messages were lost while the judge queue is empty. Submissions that stay in Q mean no judge is connected, and the admin page says so.

**Rate-limit counts live in the database.** Login, registration, password-change and contest-password counts are kept in the `rate_limits` table, so every API instance shares them and a restart keeps them. The API deletes counts whose window ended every ten minutes. Letting a locked-out administrator back in is an action on the admin pages, not a restart.

**A backup covers three things.** The PostgreSQL volume, the `DATA_DIR` blobs, and `.env.production`. With the `caddy` service enabled, also its `caddy_data` and `caddy_config` volumes, which hold what Caddy obtained and remembers. Everything else rebuilds: the judge's cache re-downloads by content hash, and the queues' lost work returns through the sweeper.

**Health checks gate the startup.** PostgreSQL answers `pg_isready`, the API answers an authenticated probe, the web server answers `/`, the judge has passed its sandbox and toolchain self-tests, and Caddy runs with the site's settings. `prod.sh` waits for all of them, so a failed start is visible immediately instead of at the first student. A container that kept failing since an earlier start is replaced first, so the old failure does not count against the new start. The start does not wait for a certificate: in `auto` mode Caddy can get one only when the domain points at the server, and it keeps trying until then. When HTTPS does not answer, `docker compose -p yato logs caddy` says why.

## API walkthrough

### Deploying and upgrading

**`docker/prod.sh`** runs the whole deployment on a first run: it generates the secrets, brings the stack up with `--wait`, prints the published port, and notes that the first registered account becomes the owner. On later runs it reuses everything and only rebuilds or re-pulls what changed.

**`.env.production`** holds the generated secrets and the tunables: the database and queue passwords, the session secret, the proxy secret, the judge token, the bind addresses and ports, the site name and timezone, and `COOKIE_SECURE`. Keep a copy beside your database backups.

**`DatabaseModule`** waits for PostgreSQL, applies the migrations in `apps/api/migrations`, and hands the ready database to the rest of the API. The wait covers containers that start in order without being ready, up to `DATABASE_WAIT_SEC`, 60 seconds by default.

**The installer upgrades in place.** Re-run the `curl … | sh` command on the server with the same `--dir`. It downloads the newest bundle, unpacks it over the old one, keeps `.env.production` and offers the earlier answers as the defaults at every prompt. Before anything changes it shows the command that backs up the database and waits for Enter; with `--yes`, or without a terminal, it shows the command and goes on. A new domain or HTTPS mode reaches the Caddy that is already running.

**An upgrade reruns the installer in place.** The bundle's compose file carries the new image tag, so the same directory moves from the old version to the new one with one run, secrets untouched.

### Languages

**Each user chooses their language under Settings → Preferences:** Automatic, English or 正體中文. Automatic, and every visitor who is not signed in, follows the browser's `Accept-Language`; any Chinese variant picks Traditional Chinese until another Chinese translation exists. The choice is stored per account, so it follows a student between computers; on a shared lab computer, logging out forgets it.

**The interface's strings live in `apps/web/messages/`**, `en.json` as the source and `zh-TW.json` for the translation. A message a translation lacks is shown in English, so a half-finished translation still works. The README in that directory explains the order to translate in, placeholders and plural forms, and the `pnpm i18n:todo` and `pnpm i18n:check` commands.

**Dates and numbers follow the chosen language** through `Intl`, while times stay in the site's time zone (`SITE_TIMEZONE`). The page states the language in `<html lang>`, and the font stack falls back to the system's Traditional Chinese fonts.

### Light and dark

**Each user chooses their colours under Settings → Preferences:** Automatic, Light or Dark. Automatic, and every visitor who is not signed in, follows the device's `prefers-color-scheme` and keeps following it while the page is open. The choice is stored per account, so it follows a student between computers; on a shared lab computer, logging out forgets it.

**The server renders a fixed choice directly.** Only Automatic sends a small inline script, carrying the request's CSP nonce, that sets `data-theme` before the body is drawn, so a light page never flashes dark. Both palettes meet the same contrast thresholds, and code blocks and the code editor follow the palette too.

**Statement images and PDF pages are shown as uploaded**, with their own colours; only the page around them changes with the palette.

### Sessions

**Each user reviews their sessions under Settings → Sessions.** The card lists everywhere the account is signed in, by browser, system and IP address, with the time of sign-in and of last use. **Sign out** ends one session and **Sign out everywhere** ends them all, the one in use included, so a student who left a lab computer signed in can end that session from another one. The exception is an account the IP restriction ties to that computer, which cannot log in from another one while the restriction is on: see [Limiting accounts to lab machines](lab-restriction.md).

**The addresses are stored with the session** and deleted with it: when the session is ended, or, if it expires first, at the next login on the site. Only the account's owner sees them; no page shows them to administrators. They are in the database, and so in its backups.

### Renewing certificates kept in files

**The installer watches the two files it was given.** In `files` mode, `yato-tls-reload.path` fires when either the certificate chain or the key changes, and `yato-tls-reload.service` runs `caddy reload --force` in the Caddy container, so the renewed certificate is loaded even though the Caddyfile did not change. This works with certbot, acme.sh and any other tool that replaces or relinks the files.

**Checking it.** `systemctl status yato-tls-reload.path` shows whether the watch is active, and `journalctl -u yato-tls-reload.service` shows the last reload. Switching away from `files` mode removes the unit and disables it on the next installer run.

### Backing up and restoring

**The PostgreSQL volume** holds every account, problem, testcase, submission, contest and board, plus the sessions and site settings. It is the site's memory.

**`DATA_DIR`** holds the problem blobs: testdata and attachments under `problems/<id>`. A restore without it leaves problems whose testdata and attachments are gone, so back it up with the database.

**The judge's cache rebuilds itself.** Cache entries are content-addressed and re-download from the API on a miss, so a lost cache costs judging time and never correctness.

**Queues hold work in flight.** RabbitMQ's durable queues survive a broker restart, and submissions whose queue messages were lost come back through the sweeper, which makes the queue volume the least critical piece to back up.

**A backup is taken while the site runs.** Run this as root in `/opt/yato/yato`, then copy the `backup` folder to another machine. Keep it private: it holds the site's passwords and secrets. In `proxy` mode there is no Caddy, so leave out its line.

```sh
compose() { docker compose -f compose.prod.yaml --env-file .env.production "$@"; }
install -d -m 700 backup
compose exec -T postgres pg_dump -U yato -Fc yato > backup/yato.dump
compose cp api:/var/lib/yato/data - > backup/data.tar
compose cp caddy:/data - > backup/caddy.tar
cp .env.production backup/env.production
```

**A new server gets the old secrets before the installer runs.** With the `backup` folder in the current directory, put the settings back as root and run the installer. It offers the old answers; nothing is there to back up yet, so press Enter at its reminder.

```sh
install -D -m 600 backup/env.production /opt/yato/yato/.env.production
curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
```

**A restore replaces everything the site holds.** Copy the `backup` folder into `/opt/yato/yato` and run this there as root. The version may be newer than the backup's: the API migrates the old database when it starts. In `proxy` mode, leave out the two mentions of Caddy.

```sh
compose() { docker compose -f compose.prod.yaml --env-file .env.production "$@"; }
compose stop caddy web api judge
compose exec -T postgres pg_restore -U yato -d postgres --clean --if-exists --create --exit-on-error < backup/yato.dump
compose cp - api:/var/lib/yato < backup/data.tar
compose cp - caddy:/ < backup/caddy.tar
sh docker/prod.sh
```

### Troubleshooting a stuck site

**`docker compose ps`** shows the state of every service — five, or six with `caddy` enabled — and `docker compose logs api`, `logs judge` or `logs caddy` explains a failure. The judge also writes its log to a file when its config names a log directory, rotated and kept.

**`JUDGE_TIMEOUT_SEC`** bounds a claim's life, 600 seconds by default. A submission still JUDGING past it goes back to waiting automatically, so a dead judge delays work instead of swallowing it.

**The admin page shows each judge's status**: online means a fetch touched it within thirty seconds, and the row lists its languages and last sighting. An offline judge means submissions stay in Q.

**Rate-limit counts are cleared from the admin pages.** An administrator chooses "Clear rate limits" in its own row on an account's admin page, and may clear only their own account or one ranked below. The site owner chooses "Clear all rate limits" under **Rate limits** in the Site settings card of the admin page to clear every count. Restarting the api no longer clears them: they live in the `rate_limits` table. A site owner locked out of the site entirely clears every count from the database with `docker compose -f compose.prod.yaml --env-file .env.production exec postgres psql -U yato -d yato -c 'TRUNCATE rate_limits'`.

### Releasing a version

**Pushing a version tag starts the release workflow.** CI runs the linters, the message checks, typechecks, unit tests, compose validation, the installer and Caddyfile tests, judge coverage and a full-stack test on a fresh runner, and exports the images that passed.

**The release job runs the bundle like a server.** It strips the build sections from the compose file, packs the bundle with `prod.sh`, the seccomp profile and the empty certificate directory the `caddy` service mounts, stamps `install.sh` with the version, and runs the installer unattended on a fresh runner with `--tls internal`. A second run gives the site another name. Before anything is published, all six services must be up, and the site must answer to the new name over HTTPS with the certificate authority it hands out. The release uploads `install.sh` next to the bundle, and its notes carry the one-line install command.

**Only tested images get published.** The workflow pushes exactly the images CI stack-tested, tags them with the version, and moves `latest` only to the highest version. The GitHub release carries the bundle and the upgrade instructions.
