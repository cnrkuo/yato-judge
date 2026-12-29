# Configuration

This page lists every setting of a running installation: the API's environment, the web server's, the Compose deployment's, and the judge daemon's config file.

## API environment

`apps/api/src/config.ts` reads these. Secrets must have at least 32 characters when set.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3001` | Listen port |
| `HOST` | `127.0.0.1` | Bind address |
| `DATABASE_URL` | `postgres://yato:yato@localhost:5432/yato` | PostgreSQL connection string |
| `DATABASE_WAIT_SEC` | `60` | How long startup waits for PostgreSQL before it fails |
| `RABBITMQ_URL` | `amqp://guest:guest@localhost:5672` | Broker connection string |
| `DB_WRITE_CONCURRENCY` | `8` | Unacknowledged write commands in flight at once |
| `DATA_DIR` | `./data` | Blob storage root: testdata and attachments |
| `SESSION_TTL_DAYS` | `30` | Session lifetime in days |
| `JUDGE_TIMEOUT_SEC` | `600` | A JUDGING submission older than this goes back to the queue |
| `SUBMIT_INTERVAL_SEC` | `60` | Seconds between one user's submissions. 0 disables the limit. Administrators are exempt |
| `BUNDLED_JUDGE_TOKEN` | unset | At 32+ characters, registers the bundled judge at boot, or replaces its token |
| `BUNDLED_JUDGE_NAME` | `bundled` | Name of the bundled judge |
| `PROXY_SECRET` | unset | Shared with the web server. If unset, the API trusts forwarded addresses from loopback only |
| `MAX_UPLOAD_MB` | `256` | Upload limit for testdata, attachments and problem packages |

## Web server environment

`apps/web` reads these.

| Variable | Default | Meaning |
|---|---|---|
| `API_URL` | `http://127.0.0.1:3001` | The API that the server calls |
| `SESSION_SECRET` | required in production | Signs the session cookie |
| `PROXY_SECRET` | unset | Sent with every forwarded visitor address |
| `PORT` | `3000` | Listen port of the built server. The development server always uses 3000 |
| `SITE_NAME` | `YATO Judge` | Name of the site |
| `SITE_TIMEZONE` | `Asia/Taipei` | Timezone of contest and scoreboard forms |
| `COOKIE_SECURE` | production default `true` | `secure` flag on the session cookie |
| `TRUSTED_PROXIES` | unset | Addresses, networks or `gateway` whose `X-Forwarded-For` the server trusts. If unset outside Compose, loopback only |
| `MAX_UPLOAD_MB` | `256` | Request body limit for administrator problem uploads |
| `PUBLISHED_ADDRESS` | unset in dev, `WEB_BIND` in Compose | Where the web port is published. With a loopback value and no `TRUSTED_PROXIES`, the server also trusts the default gateway |
| `YATO_VERSION`, `YATO_COMMIT` | from git at build time | Shown in the footer |
| `NODE_ENV` | — | `production` changes the cookie default and hides error details |

## Compose deployment

These are the keys of `.env.production`, which `docker/prod.sh` generates on the first run. If a key that has `:?` in `compose.prod.yaml` is missing, Compose stops with an error. `docker/prod.sh --env-only` writes the file with its generated secrets, and does not start the stack. The installer runs this before it adds its answers.

| Variable | Generated / default | Meaning |
|---|---|---|
| `POSTGRES_PASSWORD` | generated | PostgreSQL password |
| `RABBITMQ_PASSWORD` | generated | RabbitMQ password |
| `SESSION_SECRET` | generated | Session cookie signing key |
| `PROXY_SECRET` | generated | Web-to-API trust secret |
| `JUDGE_TOKEN` | generated (`yato_judge_…`) | Token of the bundled judge. Feeds `BUNDLED_JUDGE_TOKEN` and `YATO_JUDGE_TOKEN` |
| `WEB_BIND` | `127.0.0.1` | Address that the web port publishes on |
| `WEB_PORT` | `3000` | Published web port |
| `API_BIND` | `127.0.0.1` | Address that the API port publishes on. Set a wider one for judges on other machines |
| `API_PORT` | `3001` | Published API port |
| `COOKIE_SECURE` | `true` | `secure` flag on the session cookie |
| `SITE_NAME` | `YATO Judge` | Name of the site |
| `SITE_TIMEZONE` | `Asia/Taipei` | Site timezone |
| `TRUSTED_PROXIES` | unset | Reverse proxies whose forwarded addresses the web server trusts |
| `MAX_UPLOAD_MB` | `256` | Upload limit. After a change, run the installer again, so that its Caddy takes uploads of that size |
| `JUDGE_TIMEOUT_SEC` | `600` | Stale-claim timeout |
| `SUBMIT_INTERVAL_SEC` | `60` | Site submission interval |
| `YATO_TAG` | `latest` | Image tag to run |
| `YATO_IMAGES` | `yato` | Image registry prefix |
| `JUDGE_MEMORY` | `4g` | Judge container memory limit |
| `JUDGE_PIDS` | `1024` | Judge container process limit |
| `BUILD_CA_CERT` | unset | CA bundle for TLS-intercepting proxies. This is a build secret |

### Installer answers

The installer writes these into the same `.env.production`. A second run changes only them, and never the generated secrets above. Values are in double quotes. In them, `\` is written as `\\`, `"` as `\"`, and `$` as `$$`.

| Variable | Default | Meaning |
|---|---|---|
| `SITE_NAME` | `YATO Judge` | Name of the site |
| `SITE_TIMEZONE` | the server's own, or `Asia/Taipei` on UTC | Site timezone |
| `YATO_ACCESS` | `internet` | Who uses the site: `internet`, `lan` or `both` |
| `YATO_DOMAIN` | required for `internet`/`both` | Public or school DNS name. Empty for a `lan` install by address |
| `YATO_PUBLIC_ADDRESS` | detected | Public address that the public DNS name points at. Absent for `lan` |
| `YATO_LAN_ADDRESS` | detected | The server's address on the school network |
| `YATO_TLS` | `auto` for `internet`/`both`, `internal` for `lan` | HTTPS mode: `auto`, `files`, `proxy` or `internal` |
| `YATO_ACME_CA` | unset (Let's Encrypt) | ACME directory URL for `auto` |
| `YATO_EAB_KID` | unset | External Account Binding key id for `auto` |
| `YATO_EAB_HMAC` | unset | External Account Binding HMAC. It is never a command-line flag. The installer reads it from the prompt or the environment |
| `YATO_CERT`, `YATO_KEY` | required for `files` | Certificate chain and key that something else keeps current |
| `YATO_OWNER_USERNAME`, `YATO_OWNER_EMAIL` | asked | The owner account, only until it exists. The installer never writes its password down |
| `TRUSTED_PROXIES` | unset | In `proxy` mode, the other web server, whose forwarded addresses the site trusts |
| `WEB_BIND` | `127.0.0.1` | In `proxy` mode, `0.0.0.0` when that web server is on another machine or in a container, so every network can reach the port. Another address that you set by hand stays until you name another web server |
| `WEB_PORT`, `API_PORT` | `3000`, `3001` | On a new site, the next free port when another program has one of these |
| `COMPOSE_PROFILES` | `caddy` | Enables the Caddy service. Unset in `proxy` mode |

### Installer flags

`curl … | sh -s -- <flags>` passes flags to the installer. It then asks only for what they leave open. A wrong value stops it before anything changes. A flag that would have no effect also stops it, such as `--cert` without `--tls files`.

| Flag | Answer |
|---|---|
| `--site-name NAME` | `SITE_NAME` |
| `--access lan\|internet\|both` | `YATO_ACCESS` |
| `--domain NAME` | `YATO_DOMAIN`. A `lan` site can have one of the server's addresses here. Without `--access`, an address means `lan` |
| `--lan-address ADDRESS` | `YATO_LAN_ADDRESS` |
| `--public-address ADDRESS` | With `--access internet` or `both`: `YATO_PUBLIC_ADDRESS` |
| `--timezone ZONE` | `SITE_TIMEZONE` |
| `--owner-username NAME`, `--owner-email ADDRESS` | The owner account. Its password comes from the variable `YATO_OWNER_PASSWORD` |
| `--tls internal\|auto\|files\|proxy` | `YATO_TLS` |
| `--acme-ca URL`, `--eab-kid ID` | With `--tls auto`: `YATO_ACME_CA`, `YATO_EAB_KID`. The key comes from the variable `YATO_EAB_HMAC` |
| `--cert FILE`, `--key FILE` | With `--tls files`: `YATO_CERT`, `YATO_KEY` |
| `--proxy-address ADDRESS` | With `--tls proxy`: `TRUSTED_PROXIES`, an IPv4 address or network. Use `gateway` for a web server in a container on this machine. Separate several with commas. In such a list, a web server on this machine is `gateway` too. If a web server on this machine is the only one, it is `127.0.0.1`, as without the flag. Then the port stays closed to other machines |

| Flag | Meaning |
|---|---|
| `--yes` | Ask nothing. A missing answer takes its default. If it has none, the installer names the answer before anything changes. Without a terminal, the installer does the same |
| `--dir DIR` | Where YATO is installed, `/opt/yato` unless given. The site and its `.env.production` are in `yato/` under it. It cannot be `/` itself, or a folder with a colon in its name, which Docker cannot use |
| `--bundle FILE` | Install from this `yato-vX.Y.Z.tar.gz` and do not download one. Its images still come from the registry, unless Docker has them |
| `--help` | List the flags |

The owner's name, e-mail address and password belong together. Without questions, give all three or none. A site that has accounts ignores them. If an install stopped before it made the account, the settings still hold the name and the e-mail address. Then you must give only the password again.

While the site's database is off, the installer cannot tell if there are accounts. It then names a missing owner answer after the database starts, before the site opens.

The installer returns one of these values:

- 0 when YATO runs, also when the DNS record, the certificate or the web server in front still needs work
- 1 when something else stopped it, or when somebody else registered before it could make the owner account
- 130 after Ctrl-C

### The yato command

The installer links `/usr/local/bin/yato` to `docker/yato.sh` in the site's folder. If another program has that name, the installer does not touch it. It then shows the longer command, such as `sudo sh /opt/yato/yato/docker/yato.sh status`.

| Command | What it does | Returns |
|---|---|---|
| `yato status` | Opens the site as a visitor would, and checks its address, DNS name, certificate, judge, disk space and version | 0 when everything works, 1 otherwise |
| `yato logs [-f] [SERVICE]…` | Shows the last 200 log lines of `api`, `web`, `judge`, `caddy`, `postgres` or `rabbitmq`, or of all of them without a name. With `-f`, it continues to show new lines | |
| `yato help` | Lists these | 0 |

## Judge daemon

The command is `yato-judge [--config FILE] [--once]`. The config file is JSON with comments. A language entry in it replaces the built-in one whole. The environment overrides three keys: `YATO_API_URL`, `YATO_JUDGE_TOKEN` and `YATO_CGROUP_ROOT`. The container entrypoint sets `YATO_CGROUP_ROOT` itself when it delegates a cgroup subtree.

`YATO_READY_FILE` names a file. The daemon removes this file when it starts, and writes it after its sandbox and toolchains passed their self-tests. The image sets the variable, and the container's health check looks for the file.

| Key | Default | Meaning |
|---|---|---|
| `api_url` | `http://127.0.0.1:3001` | API base URL |
| `token` | required | Judge token. The daemon refuses to start without it |
| `work_dir` | `/var/lib/yato-judge/work` | Scratch space, one directory per task |
| `cache_dir` | `/var/lib/yato-judge/cache` | Content-addressed cache for testdata and checkers |
| `log_dir` | `/var/lib/yato-judge/logs` | Log file directory. If empty, the daemon writes no log file |
| `fetch_wait_sec` | `25` | Long-poll hold. The API caps it at 30. 0 asks without a wait |
| `poll_interval_ms` | `1000` | Least time between two fetches that found nothing |
| `run_uid`, `run_gid` | `65534` | Who submissions run as when the judge runs as root |
| `nsjail_path` | `nsjail` | The nsjail binary. The daemon looks for a bare name in PATH |
| `init_path` | `/usr/local/libexec/yato-judge/yato-init` | The PID-1 init inside every jail |
| `memory_cgroup` | `true` | Enforce memory limits with a cgroup when the system allows |
| `cgroup_root` | `/sys/fs/cgroup` | The cgroup v2 filesystem or the judge's delegated subtree |
| `output_limit_kb` | `65536` | Default output limit per run |
| `compile_time_ms` | `15000` | CPU time for a compilation |
| `compile_memory_kb` | `2097152` | Memory for a compilation |
| `max_processes` | `64` | Default limit for processes and threads |
| `checker_compile` | `/usr/bin/g++ -std=c++20 -O2 -o checker checker.cpp` | Builds a problem's checker, or its interactor with `-DENABLE_UNEXPECTED_EOF` added |
| `testlib_path` | `/usr/local/share/yato-judge/testlib.h` | testlib.h for checkers that include it |
| `checker_time_ms` | `10000` | CPU time for a checker run |
| `checker_memory_kb` | `1048576` | Memory for a checker run |
| `languages` | ten built-ins | Language id to `{ source, compile, run }`. See `DefaultLanguages()` in `judge/internal/config/config.go` |

These are the built-in variants:

| Variant | Language | Toolchain |
|---|---|---|
| `cpp` | C++17 | GCC |
| `clang-cpp17` | C++17 | Clang with libc++ |
| `cpp23` | C++23 | GCC |
| `clang-cpp23` | C++23 | Clang with libc++ |
| `c` | C (c11) | GCC |
| `clang-c` | C (c11) | Clang |
| `java` | Java | OpenJDK 21: `javac`, then run |
| `java25` | Java | OpenJDK 25: `javac`, then run |
| `py3` | Python | CPython: byte-compile step, then run |
| `pypy3` | Python | PyPy: byte-compile step, then run |

If the toolchain probe of a language fails at startup, the daemon drops the language from the announcement.

Each variant's compile command is public, and anyone can read it on the About page. The page shows the program, and any argument that is itself an absolute path, by file name only. Every other argument appears as written, also a path inside a flag such as `-I/opt/lab/include`. Thus do not put secrets in compile commands.
