# Operating the instance

## Intent

The life of a running installation: deploying, upgrading, backing up, and the first commands to reach when submissions stall or a judge goes offline. Operators run these, and teachers diagnosing their own site need them too.

## Design decisions

**One script runs the whole deployment.** `docker/prod.sh` generates the secrets on a first run, builds or pulls the images, starts the stack with `--wait`, prints the port, and reminds you that the first account registered becomes the site owner. `--no-build` skips the build step for machines that only run released images, and `--env-only` writes the secrets and exits, which the installer uses before it adds its own settings to the file.

**The installer is the front door.** It looks at the server, asks what it cannot find out, and shows every answer on one screen. Only Enter there changes anything. The steps after it can each be repeated, and the answers are written down first, so an install that stops goes on where it was. It edits only its own keys in `.env.production`, so a re-run upgrades in place and keeps the generated secrets. At the end it opens the site at its address and asks the database whether the judge has reported in; only then does it call the site ready. With `--yes` and [its flags](../reference/configuration.md#installer-flags) it runs unattended. What its steps print goes to `/var/log/yato.log`, which only root can read. For a site on the internet it asks two services outside: `api.ipify.org` for the server's public address, and Cloudflare's DNS for where the site's name leads.

**The installer and the `yato` command are one program.** Its source is in `docker/installer/`, in parts that `docker/release.sh` joins into one plain `sh` file. That file is published as `install.sh` and comes with the bundle as `docker/yato.sh`, where `/usr/local/bin/yato` leads. The command therefore knows the same rules, settings and words as the installer that made the site. The last line starts the program, so a download that breaks off runs nothing.

**Certificate files reload Caddy on their own.** In `files` mode Caddy gets copies of the two files, in `caddy/certs`, and never sees the folders they come from. The installer writes `yato-tls-reload.path`, which watches the folders of both files and of the files they link to: certbot's `live/` files are links into `archive/`. When something changes there, `yato-tls-reload.service` gives the tool ten seconds to write all its files, copies them again and runs `caddy reload --force`, so any renewal tool works without hooks.

**Secrets are generated once and kept.** The script writes `.env.production` with owner-only permissions from random bytes, and it refuses to write new secrets over an existing database volume, because a volume initialized with old passwords cannot be opened by new ones. It refuses as well when Docker cannot tell whether there is such a volume. Every later run reuses the file, and older files missing `PROXY_SECRET` get it backfilled.

**Migrations run when the API starts.** The database module waits for PostgreSQL for up to `DATABASE_WAIT_SEC`, applies the bundled migrations, logs that they are up to date, and only then serves. An upgrade that changes the schema migrates at startup, which is why the upgrade instructions say to back up the database first.

**Upgrades reuse the same directory.** Back up the database and run the installer again in the same directory: it keeps `.env.production`, and the bundle's compose file carries the new image tag. The site keeps running with its old files until the new images are on the server. A directory you set up by hand still upgrades with `sh yato/docker/prod.sh`.

**Releases ship tested images.** The release workflow builds the stack, runs it through a full-stack test, packages exactly the images that test passed, installs and upgrades the bundle on fresh machines the way people do, and only then publishes. A version that was never run is never shipped.

**The web server is the only public surface.** The web container binds to `WEB_BIND`, loopback by default, and the reverse proxy talks to it alone. The API binds to loopback or an internal network, the judge sits on an internal network with no egress, and PostgreSQL and RabbitMQ are never published.

**Caddy is part of the stack.** `compose.prod.yaml` carries a `caddy` service, off unless `COMPOSE_PROFILES=caddy` enables it. Host networking lets it bind 80 and 443 on the machine itself and reach the web container on loopback. It mounts `./caddy/Caddyfile` and `./caddy/certs` read-only, keeps its own `caddy_data` and `caddy_config` volumes, and takes `YATO_EAB_HMAC`, the key an ACME authority asks for at enrolment. The installer copies the certificate and key into `./caddy/certs`, where the Caddyfile names them at `/certs`.

**Stuck submissions re-queue themselves.** The sweeper puts a submission that stayed JUDGING past `JUDGE_TIMEOUT_SEC` back to waiting, and it re-queues waiting submissions whose queue messages were lost while the judge queue is empty. Submissions that stay in Q mean no judge is connected, and the admin page says so.

**Rate-limit counts live in the database.** Login, registration, password-change and contest-password counts are kept in the `rate_limits` table, so every API instance shares them and a restart keeps them. The API deletes counts whose window ended every ten minutes. Letting a locked-out administrator back in is an action on the admin pages, not a restart.

**A backup covers three things.** The PostgreSQL volume, the `DATA_DIR` blobs, and `.env.production`. With the `caddy` service enabled, also its `caddy_data` and `caddy_config` volumes, which hold what Caddy obtained and remembers. Everything else rebuilds: the judge's cache re-downloads by content hash, and the queues' lost work returns through the sweeper.

**Health checks gate the startup.** PostgreSQL answers `pg_isready`, the API answers an authenticated probe, the web server answers `/`, the judge has passed its sandbox and toolchain self-tests, and Caddy runs with the site's settings. `prod.sh` waits for all of them, so a failed start is visible immediately instead of at the first student. A container that kept failing since an earlier start is replaced first, so the old failure does not count against the new start. The start does not wait for a certificate: in `auto` mode Caddy can get one only when the domain points at the server, and it keeps trying until then. When HTTPS does not answer, `yato status` says why.

## API walkthrough

### Deploying and upgrading

**`docker/prod.sh`** runs the whole deployment on a first run: it generates the secrets, brings the stack up with `--wait`, prints the published port, and notes that the first registered account becomes the owner. On later runs it reuses everything and only rebuilds or re-pulls what changed.

**`.env.production`** holds the generated secrets and the tunables: the database and queue passwords, the session secret, the proxy secret, the judge token, the bind addresses and ports, the site name and timezone, and `COOKIE_SECURE`. Keep a copy beside your database backups.

**`DatabaseModule`** waits for PostgreSQL, applies the migrations in `apps/api/migrations`, and hands the ready database to the rest of the API. The wait covers containers that start in order without being ready, up to `DATABASE_WAIT_SEC`, 60 seconds by default.

**The installer upgrades in place.** Run the `curl … | sh` command again on the server. If you gave a `--dir`, copy the command from `yato help`, which has it. Its screen shows today's settings, what the upgrade will do, and the command that backs up the database. Enter upgrades; a line's number changes that answer. The site keeps running during the download and is away for about a minute after it. With `--yes`, or without a terminal, the installer goes on by itself, so back up first. The same run applies a new domain or HTTPS mode to the Caddy that is already running.

### Checking the site

**`yato status` comes in the way a visitor does.** It opens the site's address, checks that the server still has it, looks its name up in the DNS, reads the last day of the certificate, and asks the site whether it hears from the judge. Behind another web server, it also tries whether YATO takes a form from there. It also shows the free disk space and tells when a newer version is out. For everything that doesn't work it names the next step, such as the DNS record to change or the reason the certificate authority gave. It returns 0 only when everything works, so a monitoring job can run it.

**`yato logs [service]` shows what the site has been saying:** the last 200 lines of one service, or of all of them, and `-f` keeps following. The services are `api`, `web`, `judge`, `caddy`, `postgres` and `rabbitmq`.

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

**The installer watches the two files it was given.** In `files` mode, `yato-tls-reload.path` fires when either the certificate chain or the key changes. `yato-tls-reload.service` waits ten seconds, so that both files have arrived, and runs `caddy reload --force` in the Caddy container, so the renewed certificate is loaded even though the Caddyfile did not change. This works with certbot, acme.sh and any other tool that replaces or relinks the files.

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

**A new server gets the old secrets before the installer runs.** With the `backup` folder in the current directory, put the settings back as root and run the installer. It has the old answers already and asks only for an owner account. Any will do, because the restore brings the old accounts back.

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

**`yato status`** names what doesn't work, and `yato logs api`, `yato logs judge` or `yato logs caddy` explains a failure. A site set up by hand has the same in `sh yato/docker/yato.sh status`, `docker compose ps` and `docker compose logs`. The judge also writes its log to a file when its config names a log directory, rotated and kept.

**`JUDGE_TIMEOUT_SEC`** bounds a claim's life, 600 seconds by default. A submission still JUDGING past it goes back to waiting automatically, so a dead judge delays work instead of swallowing it.

**The admin page shows each judge's status**: online means a fetch touched it within thirty seconds, and the row lists its languages and last sighting. An offline judge means submissions stay in Q.

**Rate-limit counts are cleared from the admin pages.** An administrator chooses "Clear rate limits" in its own row on an account's admin page, and may clear only their own account or one ranked below. The site owner chooses "Clear all rate limits" under **Rate limits** in the Site settings card of the admin page to clear every count. Restarting the api no longer clears them: they live in the `rate_limits` table. A site owner locked out of the site entirely clears every count from the database with `docker compose -f compose.prod.yaml --env-file .env.production exec postgres psql -U yato -d yato -c 'TRUNCATE rate_limits'`.

### The judge does not start

**The judge tests its sandbox before it takes work,** and stops when the test fails, so that no submission ever runs without one. The installer and `yato status` show its last words, and `yato logs judge` shows all of them. Docker keeps starting it again, so once the cause is gone, the judge comes up by itself within about a minute.

**`sandbox self-test failed`** means that the system doesn't let the judge build a sandbox. On Ubuntu 24.04 and later, `sysctl kernel.apparmor_restrict_unprivileged_userns` must answer 0. The installer writes that setting into `/etc/sysctl.d/99-yato.conf`, and `sudo sysctl --system` applies it again after another program has changed it.

**A server that is itself a container** can't change such settings, because they belong to the machine it runs on. `systemd-detect-virt --container` names its kind, or answers `none` on a real or virtual machine. YATO needs one of those.

**`no language has a working toolchain`** means that no compiler passed its test. The released image has them all, so look at the judge's own config file first, if you gave it one.

### Removing YATO

**This deletes the site with every account, problem and submission.** Run it as root, after a [backup](#backing-up-and-restoring) if anything on the site is still needed. Docker stays, and so do the firewall's rules for ports 80 and 443. The kernel setting for the judge's sandbox ends when the server restarts.

```sh
cd /opt/yato/yato
docker compose -f compose.prod.yaml --env-file .env.production down --volumes --rmi all
cd /
systemctl disable --now yato-tls-reload.path 2> /dev/null
rm -rf /opt/yato /usr/local/bin/yato /var/log/yato.log /etc/sysctl.d/99-yato.conf /etc/systemd/system/yato-tls-reload.*
```

### Releasing a version

**Pushing a version tag starts the release workflow.** CI runs the linters, the message checks, typechecks, unit tests, compose validation, the installer and Caddyfile tests, judge coverage and a full-stack test on a fresh runner, and exports the images that passed.

**The release job runs the bundle like a server.** It strips the build sections from the compose file, joins `docker/installer/` into `install.sh` with the version in it, packs the bundle with `prod.sh`, the `yato` command, the seccomp profile and the empty certificate directory the `caddy` service mounts, and runs the installer unattended on a fresh runner with `--tls internal`. A second run gives the site another name. Before anything is published, all six services must be up, and the site must answer to the new name over HTTPS with the certificate authority it hands out. The release uploads `install.sh` next to the bundle, and its notes carry the one-line install command.

**Two more machines install the way people do.** On one, other programs hold ports 3000 and 3001, and a script types every answer into a terminal, signs in as the owner and runs `yato status`. The other installs the newest published release, makes an account and a problem, upgrades with one Enter, and looks for both. The script is `docker/installer/test/real.sh`.

**A Windows machine tries the page for lab computers.** Edge, Chrome and Firefox must refuse a site with a certificate made on the server, and open it after the page's line has run. The script is `docker/installer/test/lab-computer.sh`.

**The size of the download is a number in the installer.** After publishing, the workflow adds up the images and leaves a warning when they are more than 15 % away from `download_size` in `docker/installer/review.sh`. Change the number there for the next release.

**Only tested images get published.** The workflow pushes exactly the images CI stack-tested, tags them with the version, and moves `latest` only to the highest version. The GitHub release carries the bundle and the upgrade instructions.
