# Operating the instance

## Intent

This page explains the life of a running installation. It covers how to deploy, upgrade and back up the site, and the first commands to use when submissions stall or a judge goes offline. Operators run these. Teachers who diagnose their own site need them too.

## Design decisions

**One script runs the whole deployment.** `docker/prod.sh` generates the secrets on a first run, builds or pulls the images, and starts the stack with `--wait`. Then it prints the port and reminds you that the first account registered becomes the site owner. `--no-build` skips the build step, for machines that only run released images. `--env-only` writes the secrets and exits. The installer uses it before it adds its own settings to the file.

**The installer is the main entry point.** It examines the server, asks for what it cannot detect, and shows every answer on one screen. Nothing changes until you press Enter there. The installer saves the answers first, and you can repeat each step after that. Thus an install that stops continues where it was.

It edits only its own keys in `.env.production`. Thus a second run upgrades in place and keeps the generated secrets. At the end, it opens the site at its address and asks the database if the judge reported. Only then does it call the site ready. With `--yes` and [its flags](../reference/configuration.md#installer-flags), it runs unattended.

The output of its steps goes to `/var/log/yato.log`, which only root can read. For a site on the internet, the installer asks two outside services:

- `api.ipify.org`, for the server's public address
- Cloudflare's DNS, for the address that the site's name leads to

**The installer and the `yato` command are one program.** Its source is in `docker/installer/`, in parts that `docker/release.sh` joins into one plain `sh` file. The release publishes that file as `install.sh`. The bundle also has it as `docker/yato.sh`, and `/usr/local/bin/yato` links to it there. Thus the command knows the same rules, settings and words as the installer that made the site. The last line starts the program, so an incomplete download runs nothing.

**New certificate files reload Caddy automatically.** In `files` mode, Caddy has copies of the two files, in `caddy/certs`, and never sees the folders that they come from. The installer writes `yato-tls-reload.path`. This unit watches the folders of both files, and of the files that they link to, because certbot's `live/` files are links into `archive/`.

When something changes there, `yato-tls-reload.service` does these steps:

1. It gives the tool ten seconds to write all its files.
2. It copies the files again.
3. It runs `caddy reload --force`.

Thus any renewal tool works without hooks.

**The script generates the secrets once and keeps them.** It writes `.env.production` from random bytes, with owner-only permissions. If a database volume already exists, it refuses to write new secrets, because new passwords cannot open a volume that was initialized with old ones. It also refuses when Docker cannot tell if there is such a volume. Every later run reuses the file. If an older file has no `PROXY_SECRET`, the script adds it.

**Migrations run when the API starts.** The database module waits for PostgreSQL for up to `DATABASE_WAIT_SEC`. It applies the bundled migrations and logs that they are up to date. Only then does the API serve requests. An upgrade that changes the schema migrates at startup. This is why the upgrade instructions tell you to back up the database first.

**Upgrades reuse the same directory.** Back up the database. Then run the installer again in the same directory. It keeps `.env.production`, and the bundle's compose file carries the new image tag. The site continues to run with its old files until the new images are on the server. A directory that you set up by hand still upgrades with `sh yato/docker/prod.sh`.

**A release contains only tested images.** The release workflow does these steps:

1. It builds the stack and runs a full-stack test on it.
2. It packages exactly the images that passed the test.
3. It installs and upgrades the bundle on fresh machines, in the way that people do.
4. Only then does it publish.

Thus a version that never ran never ships.

**The web server is the only public surface.** The web container binds to `WEB_BIND`, loopback by default, and the reverse proxy connects only to it. The API binds to loopback or an internal network. The judge is on an internal network with no egress. PostgreSQL and RabbitMQ never have a published port.

**Caddy is part of the stack.** `compose.prod.yaml` has a `caddy` service, which is off unless `COMPOSE_PROFILES=caddy` enables it. With host networking, it binds 80 and 443 on the machine itself and reaches the web container on loopback. It mounts `./caddy/Caddyfile` and `./caddy/certs` read-only, and keeps its own `caddy_data` and `caddy_config` volumes. It takes `YATO_EAB_HMAC`, the key that an ACME authority asks for at enrolment. The installer copies the certificate and key into `./caddy/certs`, and the Caddyfile names them at `/certs`.

**Stuck submissions go back to the queue automatically.** If a submission stays JUDGING past `JUDGE_TIMEOUT_SEC`, the sweeper puts it back to waiting. While the judge queue is empty, the sweeper also queues the waiting submissions whose queue messages were lost. Submissions that stay in Q mean that no judge is connected, and the admin page says so.

**Rate-limit counts live in the database.** The `rate_limits` table holds the counts for login, registration, password changes and contest passwords. Thus every API instance shares them, and a restart keeps them. Every ten minutes, the API removes the counts whose window ended. To let a locked-out administrator in again, use the admin pages and not a restart.

**A backup covers three things.** These are the PostgreSQL volume, the `DATA_DIR` blobs, and `.env.production`. If the `caddy` service is enabled, also back up its `caddy_data` and `caddy_config` volumes, which hold what Caddy received and remembers. Everything else rebuilds. The judge's cache downloads again by content hash, and the sweeper returns the work that the queues lost.

**Health checks gate the startup.** `prod.sh` waits until all of these are true:

- PostgreSQL answers `pg_isready`.
- The API answers a call to `auth.me`.
- The web server answers `/`.
- The judge passed its sandbox and toolchain self-tests.
- Caddy runs with the site's settings.

Thus a failed start is visible immediately, and not when the first student comes. If a container kept failing since an earlier start, the script replaces it first, so the old failure does not count against the new start.

The start does not wait for a certificate. In `auto` mode, Caddy can receive one only when the domain points at the server, and it tries again until then. If HTTPS does not answer, `yato status` says why.

## API walkthrough

### Deploying and upgrading

**`docker/prod.sh`** runs the whole deployment on a first run:

1. It generates the secrets.
2. It starts the stack with `--wait`.
3. It prints the published port, and notes that the first registered account becomes the owner.

On later runs, it reuses everything, and only builds or pulls again what changed.

**`.env.production`** holds the generated secrets and the settings:

- the database and queue passwords
- the session secret, the proxy secret and the judge token
- the bind addresses and ports
- the site name and timezone
- `COOKIE_SECURE`

Keep a copy with your database backups.

**`DatabaseModule`** waits for PostgreSQL, applies the migrations in `apps/api/migrations`, and gives the ready database to the rest of the API. The wait covers containers that start in order but are not ready yet. It lasts up to `DATABASE_WAIT_SEC`, 60 seconds by default.

**The installer upgrades in place.**

1. Run the `curl … | sh` command again on the server. If you gave a `--dir`, copy the command from `yato help`, which includes it.
2. Read the screen. It shows today's settings, what the upgrade will do, and the command that backs up the database.
3. To change an answer, type the number of its line.
4. To upgrade, press Enter.

The site continues to run during the download, and is offline for about a minute after it. With `--yes`, or without a terminal, the installer does not wait for you, so back up first. The same run applies a new domain or HTTPS mode to the Caddy that is already running.

### Checking the site

**`yato status` comes in the way a visitor does.**

- It opens the site's address, and checks that the server still has that address.
- It asks the DNS for the site's name.
- It reads the last day of the certificate.
- It asks the site if it hears from the judge.
- Behind another web server, it also tests if YATO accepts a form from there.

It also shows the free disk space, and says when a newer version is available. For everything that does not work, it names the next step. Examples are the DNS record to change, or the reason that the certificate authority gave. It returns 0 only when everything works, so a monitoring job can run it.

**`yato logs [service]` shows the site's logs.** It prints the last 200 lines of one service, or of all of them. With `-f`, it continues to show new lines. The services are `api`, `web`, `judge`, `caddy`, `postgres` and `rabbitmq`.

### Languages

**Each user selects their language under Settings → Preferences:** Automatic, English or 正體中文. Automatic follows the browser's `Accept-Language`, and so do the pages for every visitor who is not signed in. Any Chinese variant gives Traditional Chinese, until another Chinese translation exists. The site stores the choice per account, so it follows a student between computers. On a shared lab computer, a logout forgets it.

**The interface's strings are in `apps/web/messages/`.** `en.json` is the source, and `zh-TW.json` is the translation. If a translation lacks a message, the page shows it in English. Thus an incomplete translation still works. The README in that directory explains the order of translation, placeholders and plural forms, and the `pnpm i18n:todo` and `pnpm i18n:check` commands.

**Dates and numbers follow the selected language** through `Intl`, but times stay in the site's time zone (`SITE_TIMEZONE`). The page states the language in `<html lang>`. The font stack has the system's Traditional Chinese fonts as a fallback.

### Light and dark

**Each user selects their colours under Settings → Preferences:** Automatic, Light or Dark. Automatic follows the device's `prefers-color-scheme`, and continues to follow it while the page is open. The same applies to every visitor who is not signed in. The site stores the choice per account, so it follows a student between computers. On a shared lab computer, a logout forgets it.

**The server renders a fixed choice directly.** Only Automatic sends a small inline script, which carries the request's CSP nonce. The script sets `data-theme` before the browser draws the body, so a light page never flashes dark. Both palettes meet the same contrast thresholds. Code blocks and the code editor follow the palette too.

**Statement images and PDF pages keep their own colours.** The site shows them as uploaded, and only the page around them changes with the palette.

### Sessions

**Each user reviews their sessions under Settings → Sessions.** The card lists every place where the account is signed in, by browser, system and IP address. It also shows the times of sign-in and of last use. **Sign out** ends one session. **Sign out everywhere** ends all of them, and the one in use too. Thus a student who left a lab computer signed in can end that session from another computer.

The exception is an account that the IP restriction ties to that computer. It cannot log in from another computer while the restriction is on. See [Limiting accounts to lab machines](lab-restriction.md).

**YATO stores the addresses with the session** and removes them with it. This happens when the session ends or, if it expires first, at the next login on the site. Only the account's owner sees the addresses, and no page shows them to administrators. They are in the database, and thus in its backups.

### Renewing certificates kept in files

**A watch covers the two files that you gave to the installer.** In `files` mode, `yato-tls-reload.path` fires when the certificate chain or the key changes. `yato-tls-reload.service` waits ten seconds, so that both files are there. Then it runs `caddy reload --force` in the Caddy container. Thus Caddy loads the renewed certificate, although the Caddyfile did not change. This works with certbot, acme.sh and any other tool that replaces or relinks the files.

**To check the watch,** use `systemctl status yato-tls-reload.path`, which shows if it is active. `journalctl -u yato-tls-reload.service` shows the last reload. After a change from `files` mode to another mode, the next installer run disables the units and removes them.

### Backing up and restoring

**The PostgreSQL volume** holds every account, problem, testcase, submission, contest and scoreboard, plus the sessions and the site settings.

**`DATA_DIR`** holds the problem blobs: testdata and attachments under `problems/<id>`. A restore without it leaves problems without their testdata and attachments, so back it up with the database.

**The judge's cache rebuilds itself.** Cache entries are content-addressed, and on a miss the judge downloads them from the API again. Thus a lost cache costs judging time and never correctness.

**Queues hold work in flight.** RabbitMQ's durable queues survive a broker restart, and the sweeper returns submissions whose queue messages were lost. Thus the queue volume is the least critical part to back up.

**You can back up while the site runs.** Run this as root in `/opt/yato/yato`. In `proxy` mode there is no Caddy, so omit its line.

```sh
compose() { docker compose -f compose.prod.yaml --env-file .env.production "$@"; }
install -d -m 700 backup
compose exec -T postgres pg_dump -U yato -Fc yato > backup/yato.dump
compose cp api:/var/lib/yato/data - > backup/data.tar
compose cp caddy:/data - > backup/caddy.tar
cp .env.production backup/env.production
```

Then copy the `backup` folder to another machine. Keep it private, because it holds the site's passwords and secrets.

**A new server needs the old secrets before the installer runs.** Go to the directory that has the `backup` folder. As root, put the settings back and run the installer:

```sh
install -D -m 600 backup/env.production /opt/yato/yato/.env.production
curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
```

The installer then has the old answers, and asks only for an owner account. Any account is good, because the restore brings the old accounts back.

**A restore replaces everything that the site holds.** Copy the `backup` folder into `/opt/yato/yato`, and run this there as root. The version may be newer than the backup's, because the API migrates the old database when it starts. In `proxy` mode, omit the two mentions of Caddy.

```sh
compose() { docker compose -f compose.prod.yaml --env-file .env.production "$@"; }
compose stop caddy web api judge
compose exec -T postgres pg_restore -U yato -d postgres --clean --if-exists --create --exit-on-error < backup/yato.dump
compose cp - api:/var/lib/yato < backup/data.tar
compose cp - caddy:/ < backup/caddy.tar
sh docker/prod.sh
```

### Troubleshooting a stuck site

**`yato status`** names what does not work, and `yato logs api`, `yato logs judge` or `yato logs caddy` explains a failure. For a site that you set up by hand, use `sh yato/docker/yato.sh status`, `docker compose ps` and `docker compose logs`. If the judge's config names a log directory, the judge also writes its log to a file there and rotates it.

**`JUDGE_TIMEOUT_SEC`** limits the life of a claim, 600 seconds by default. A submission that is still JUDGING after that goes back to waiting automatically. Thus a dead judge delays work and does not lose it.

**The admin page shows each judge's status.** Online means that a fetch marked the judge as seen within thirty seconds. The row lists its languages and the time when it was last seen. If the judge is offline, submissions stay in Q.

**You clear rate-limit counts on the admin pages.** An administrator selects "Clear rate limits", in its own row on an account's admin page. They may clear only their own account or one that ranks below. To clear every count, the site owner selects "Clear all rate limits" under **Rate limits** in the Site settings card of the admin page.

A restart of the API does not clear the counts, because they are in the `rate_limits` table. If the site owner is locked out of the site entirely, they clear every count from the database with `docker compose -f compose.prod.yaml --env-file .env.production exec postgres psql -U yato -d yato -c 'TRUNCATE rate_limits'`.

### The judge does not start

**The judge tests its sandbox before it takes work.** If the test fails, the judge stops, so no submission ever runs without a sandbox. The installer and `yato status` show its last words, and `yato logs judge` shows its log. Docker starts the judge again and again. Thus, after you remove the cause, the judge comes back by itself within about a minute.

**`sandbox self-test failed`** means that the system does not let the judge build a sandbox. On Ubuntu 24.04 and later, `sysctl kernel.apparmor_restrict_unprivileged_userns` must answer 0. The installer writes that setting into `/etc/sysctl.d/99-yato.conf`. If another program changed it, `sudo sysctl --system` applies it again.

**A server that is itself a container** cannot change such settings, because they belong to the machine that it runs on. `systemd-detect-virt --container` names the kind of container, or answers `none` on a real or virtual machine. YATO needs a real or virtual machine.

**`no language has a working toolchain`** means that no compiler passed its test. The released image has all of them. If you gave the judge a config file of its own, examine that file first.

### Removing YATO

**This removes the site with every account, problem and submission.** If you still need anything on the site, make a [backup](#backing-up-and-restoring) first. Then run this as root. Docker stays, and so do the firewall's rules for ports 80 and 443. The kernel setting for the judge's sandbox ends when the server restarts.

```sh
cd /opt/yato/yato
docker compose -f compose.prod.yaml --env-file .env.production down --volumes --rmi all
cd /
systemctl disable --now yato-tls-reload.path 2> /dev/null
rm -rf /opt/yato /usr/local/bin/yato /var/log/yato.log /etc/sysctl.d/99-yato.conf /etc/systemd/system/yato-tls-reload.*
```

### Releasing a version

**A pushed version tag starts the release workflow.** On a fresh runner, CI runs these checks:

- the linters and the message checks
- the typechecks and the unit tests
- the compose validation
- the installer and Caddyfile tests
- the judge coverage
- a full-stack test

Then it exports the images that passed.

**The release job runs the bundle like a server.** It does these steps on a fresh runner:

1. It strips the build sections from the compose file.
2. It joins `docker/installer/` into `install.sh`, with the version in it.
3. It packs the bundle with `prod.sh`, the `yato` command, the seccomp profile, and the empty certificate directory that the `caddy` service mounts.
4. It runs the installer unattended with `--tls internal`.
5. It runs the installer a second time, to give the site another name.

Before the workflow publishes anything, all six services must be up. The site must also answer to the new name over HTTPS, with the certificate authority that it gives to visitors. The release uploads `install.sh` next to the bundle, and its notes carry the one-line install command.

**Two more machines install the way people do.** On one, other programs hold ports 3000 and 3001. A script types every answer into a terminal, signs in as the owner and runs `yato status`. On the other, the script installs the newest published release, and makes an account and a problem. Then it upgrades with one Enter, and looks for both. The script is `docker/installer/test/real.sh`.

**A Windows machine tries the page for lab computers.** Edge, Chrome and Firefox must refuse a site with a certificate made on the server. After the page's line ran, they must open it. The script is `docker/installer/test/lab-computer.sh`.

**The size of the download is a number in the installer.** After it publishes, the workflow adds the sizes of the images. If the sum is more than 15 % away from `download_size` in `docker/installer/review.sh`, the workflow leaves a warning. Change the number there for the next release.

**The workflow publishes only tested images.** It pushes exactly the images that CI tested as a stack, tags them with the version, and moves `latest` only to the highest version. The GitHub release carries the bundle and the upgrade instructions.
