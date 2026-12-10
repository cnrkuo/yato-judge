# Interactive Installer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh` takes a fresh Ubuntu or Debian server to a running YATO site with HTTPS. It asks for the site name, who opens the site, the domain and the TLS setup, and guides the user through DNS and certificates.

**Architecture:**
- `docker/install.sh` is one POSIX `sh` script. Every line is inside a function, and `main "$@"` is the last line.
- It reads answers from the terminal (`/dev/tty`), or from flags when there's no terminal.
- It installs Docker if needed, unpacks the release bundle into `/opt/yato`, and writes its answers into `.env.production` and `caddy/Caddyfile`. Then it starts the stack with the bundle's own `docker/prod.sh`.
- HTTPS comes from a new `caddy` service in `compose.prod.yaml`. It sits behind a Compose profile and runs on the host's network.
- For certificate files kept current by another tool, a systemd path unit reloads Caddy when they change.

**Tech Stack:** POSIX sh, Docker Compose profiles, Caddy 2 (`docker.io/library/caddy:2-alpine`, pinned by major version like `rabbitmq:4-alpine`), systemd path units, DNS-over-HTTPS JSON through `curl`, GitHub Actions.

**Spec:** `plans/specs/install-script.md`. Read it first; this plan doesn't repeat its goals.

## Global Constraints

- **Supported systems:** Ubuntu 22.04, 24.04 and 26.04, and Debian 12 and 13, on `x86_64`. Anything else stops with `install: unsupported system <ID> <VERSION_ID> on <arch>; supported: Ubuntu 22.04, 24.04, 26.04 and Debian 12, 13 on x86_64`.
- **Nothing runs while the script loads.** It only defines functions and defaults; `main "$@"` is the last line.
- **Privileged commands run through `$sudo`.** It's empty when `id -u` is 0 and `sudo` otherwise. With neither available, the script stops with `install: run it as root or install sudo`.
  - The install directory, `.env.production` (mode 0600) and the unit files are written through `$sudo`.
  - `docker compose` runs through `$sudo` too.
- **Prompts:**
  - They read `$YATO_TTY` (default `/dev/tty`) and show the default in brackets: `Site name [YATO Judge]:`.
  - Choices are numbered, and the user may type the number or the name.
  - **With `--yes`,** a question with a default takes it, and a question without one needs its flag.
  - **Without `--yes`** and with no readable terminal, every answer must come from its flag.
  - A missing answer stops the script with `install: no terminal to ask; pass --<flag>`.
- **Flags:**
  - `--dir DIR` (default `/opt/yato`), `--bundle FILE`, `--yes`;
  - `--site-name`;
  - `--access internet|lan|both`;
  - `--domain`, `--public-address`, `--lan-address`;
  - `--tls auto|files|proxy|internal`;
  - `--acme-ca URL`, `--eab-kid ID`;
  - `--cert FILE`, `--key FILE`, `--proxy-address ADDR`.

  The EAB HMAC is never a flag: it comes from the prompt or `YATO_EAB_HMAC`.
- **The installer's keys** in `.env.production`:
  - `SITE_NAME`;
  - `YATO_ACCESS`, `YATO_DOMAIN`, `YATO_PUBLIC_ADDRESS`, `YATO_LAN_ADDRESS`, `YATO_TLS`;
  - `YATO_ACME_CA`, `YATO_EAB_KID`, `YATO_EAB_HMAC`;
  - `YATO_CERT`, `YATO_KEY`, `YATO_CERT_DIR`;
  - `TRUSTED_PROXIES`, `WEB_BIND` and `COMPOSE_PROFILES`.

  No other line is changed, so the secrets `docker/prod.sh` generated survive every re-run.
- **Quoting values in `.env.production`.** Compose's env-file format has no escape for `'` inside single quotes; this was checked against Docker Compose 5.7. So every value the installer writes is double-quoted, with `\` written as `\\`, `"` as `\"` and `$` as `$$`. `get_env` undoes the same three escapes.
- **Test hooks are environment variables:**
  - `YATO_OS_RELEASE`, default `/etc/os-release`;
  - `YATO_SYSCTL_DIR`, default `/etc/sysctl.d`;
  - `YATO_SYSTEMD_DIR`, default `/etc/systemd/system`;
  - `YATO_RELEASES`, default `https://github.com/cnrkuo/yato-judge/releases/download`;
  - `YATO_DOH`, default `https://cloudflare-dns.com/dns-query`;
  - `YATO_MYIP`, default `https://api.ipify.org`;
  - `YATO_TTY`, default `/dev/tty`.
- **Tests** live in `docker/install.test.sh`, in `docker/release.test.sh`'s style:
  - the `ok`, `exits` and `refused` helpers, a `$tmp` directory, and names reading "subject: scenario, result";
  - fake commands on `PATH`, each appending its arguments to `$tmp/calls`;
  - the bundle under test is built with the real `sh docker/release.sh bundle 1.2.3 "$tmp/dist"`, and the script is run as `sed s/@VERSION@/1.2.3/ docker/install.sh > "$tmp/install.sh"`.
- **Docs to update:** `docs/getting-started.md`, `docs/diving-deeper/operating.md`, `docs/reference/configuration.md`, and the install line in `README.md`.

## Review Focus

- **A site name like `北一女 "Judge" $1 it's # \x`.** It must reach the site exactly. (Task 2 test: `docker compose … config --environment` prints `SITE_NAME=北一女 "Judge" $1 it's # \x`.)
- **certbot's `live/` paths, which are links into `../../archive/`.** The mounted directory must hold the link targets as well. (Task 4 test: `YATO_CERT_DIR` is `/etc/letsencrypt`.)
- **Renewed certificate files with an unchanged Caddyfile.** `caddy reload` skips a reload when the config hasn't changed, so the new certificate would never be loaded without `--force`. (Task 4 test: the unit's command ends in `--force`.)
- **A CAA record only on a parent domain,** such as `school.edu.tw` allowing `digicert.com` while `judge.cs.school.edu.tw` has none. The walk up the labels must find it, in both answer formats a DoH resolver may use. (Task 3 tests.)
- **`both` behind a router, where the public address isn't on any interface.** The port-forwarding instructions must appear, naming the LAN address. (Task 3 test.)

---

### Task 1: The Caddy service in the stack

**Files:**
- Modify: `compose.prod.yaml`. Add a `caddy` service:
  - `<<: *restart`, `profiles: [caddy]`, `image: docker.io/library/caddy:2-alpine`, `network_mode: host`;
  - `environment: { YATO_EAB_HMAC: "${YATO_EAB_HMAC:-}" }`;
  - volumes: `./caddy/Caddyfile:/etc/caddy/Caddyfile:ro`, `caddy_data:/data`, `caddy_config:/config`, and `${YATO_CERT_DIR:-./caddy/no-certs}:${YATO_CERT_DIR:-/no-certs}:ro`. Each certificate directory appears in the container at its host path, so the Caddyfile names host paths.
  - `depends_on: { web: { condition: service_started } }`.

  Add the volumes `caddy_data` and `caddy_config`.
- Modify: `docker/release.sh`. `bundle` adds `yato/caddy/no-certs/.keep`, an empty file, so the default mount exists.
- Modify: `docker/release.test.sh`

**Interfaces:**
- Produces:
  - `COMPOSE_PROFILES=caddy` in `.env.production` turns Caddy on. Compose reads it from `--env-file`; this was checked.
  - The Caddyfile is at `<dir>/yato/caddy/Caddyfile`.

- [ ] **Step 1: Write the failing tests** in `release.test.sh`:
  - `ok "bundle: has an empty certificate mount"`: the bundle lists `yato/caddy/no-certs/.keep`.
  - `ok "bundle: compose runs Caddy only in its profile"`: `docker compose -f <unpacked>/compose.prod.yaml --env-file <env> config --services`, with an env file holding the five secrets.
    - It lists `caddy` with `COMPOSE_PROFILES=caddy`.
    - It doesn't list it without that line.
- [ ] **Step 2:** Run `sh docker/release.test.sh`. Expected: the new cases FAIL.
- [ ] **Step 3:** Implement the service, the volumes and the bundle change.
- [ ] **Step 4:** Run `sh docker/release.test.sh` and the CI compose validation command from `.github/workflows/ci.yaml`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(docker): an optional Caddy service for HTTPS`.

### Task 2: The script's frame: checks, prompts, Docker, bundle, settings

**Files:**
- Create: `docker/install.sh`, `docker/install.test.sh`
- Modify: `docker/prod.sh`. Add `--env-only`, which writes `.env.production` if it's missing and exits before `docker compose`. The installer needs the secrets in place before it adds its answers, and the stack must not start yet.
- Modify: `.github/workflows/ci.yaml`. Add `- run: sh docker/install.test.sh` after `sh docker/release.test.sh`.

**Interfaces:**
- Produces shell functions for later tasks:
  - `say TEXT`: prints to stderr. `die REASON`: prints `install: REASON` and exits 1.
  - `ask VAR PROMPT DEFAULT FLAG`: sets `VAR` from its flag variable, else from the prompt, else follows the rules in Global Constraints. An empty `DEFAULT` means the question has none.
  - `choose VAR PROMPT DEFAULT FLAG OPTION…`: the same, as numbered choices, rejecting anything that isn't one of the `OPTION`s.
  - `set_env KEY VALUE`, `unset_env KEY` and `get_env KEY`: these act on `$env_file`, using the quoting in Global Constraints.
    - `set_env` replaces the key's line, or appends one.
    - `get_env` reads both the installer's quoted lines and `prod.sh`'s unquoted ones.
  - `$install_dir`, default `/opt/yato`, and `$env_file`, which is `$install_dir/yato/.env.production`.
  - Stub functions that later tasks fill in: `configure_access`, `configure_tls`, `write_units` and `finish`.

- [ ] **Step 1: Write the failing tests:**
  - `ok "system: Ubuntu 22.04, 24.04, 26.04 and Debian 12, 13 pass"`, one `os-release` fixture each.
  - `refused "system: Fedora 41, lists the supported systems" "supported: Ubuntu 22.04"`.
  - `refused "system: aarch64, says x86_64" "on aarch64"`.
  - `refused "privileges: a user without sudo, says how" "run it as root or install sudo"`.
  - `ok "kernel: Ubuntu 24.04, writes the setting"`. `$YATO_SYSCTL_DIR/99-yato.conf` holds `kernel.apparmor_restrict_unprivileged_userns = 0`, and `sysctl --system` was called.
  - `ok "kernel: Ubuntu 22.04 and Debian 12, write nothing"`.
  - `ok "docker: missing, installs from Docker's repository"`. The calls include the keyring at `/etc/apt/keyrings/docker.asc`, the source `https://download.docker.com/linux/ubuntu noble stable`, and `apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin`.
  - `refused "docker: without Compose, names the plugin" "docker-compose-plugin"`.
  - `refused "download: fails, touches nothing" "cannot download"`. The fake `curl` exits 22, and `--dir` doesn't exist afterwards.
  - `refused "prompts: no terminal, names the flag" "pass --site-name"`, with `YATO_TTY=/nonexistent` and no `--yes`.
  - `ok "prompts: --yes, takes the defaults"`. `SITE_NAME` becomes `YATO Judge`.
  - `ok "set_env: an odd site name, reaches Compose exactly"`. This uses the real `docker`, found before `PATH` is faked. After `set_env SITE_NAME '北一女 "Judge" $1 it'"'"'s # \x'`, `docker compose -f <dir>/yato/compose.prod.yaml --env-file <env> config --environment` prints that exact line.
  - `ok "set_env: leaves the secrets alone"`. The five secret lines are byte-identical before and after.
  - `ok "prod.sh: --env-only, writes the file and starts nothing"`. The fake `docker` records `volume ls` and no `compose`.
  - `ok "load: half the script, runs nothing"`. Piping the first `$(($(wc -l < docker/install.sh) / 2))` lines to `sh` leaves `$tmp/calls` empty.
- [ ] **Step 2:** Run `sh docker/install.test.sh`. Expected: FAIL, because the script doesn't exist.
- [ ] **Step 3: Implement the frame.** `main` runs, in this order:
  1. parse the flags;
  2. check privileges and the system;
  3. download `$YATO_RELEASES/v$version/yato-v$version.tar.gz` (or take `--bundle`) into a temporary file, and check that `tar -tzf` lists `yato/compose.prod.yaml`;
  4. install or check Docker;
  5. apply the kernel setting;
  6. unpack into `$install_dir`;
  7. run `sh docker/prod.sh --env-only`;
  8. ask for the site name;
  9. call `configure_access`, `configure_tls` and `write_units`;
  10. run `sh docker/prod.sh`;
  11. call `finish`.

  `version=@VERSION@` is a line of its own near the top, for `release.sh` to stamp.
- [ ] **Step 4:** Run `sh docker/install.test.sh`, then `shellcheck docker/install.sh` if it's installed. Expected: PASS.
- [ ] **Step 5:** Commit `feat(docker): the installer's frame`.

### Task 3: Access, DNS and TLS questions, and the Caddyfile

**Files:**
- Modify: `docker/install.sh`, `docker/install.test.sh`
- Create: `docker/caddyfile.test.sh`. It sources the installer's functions, renders each mode's Caddyfile and checks it with `docker run --rm -v <file>:/etc/caddy/Caddyfile:ro … docker.io/library/caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile`. For `files`, it creates a self-signed pair with `openssl req -x509` and mounts it.
- Modify: `.github/workflows/ci.yaml`. Add `- run: sh docker/caddyfile.test.sh` in the same job.

**Interfaces:**
- Consumes: Task 2's `ask`, `choose`, `set_env`, `unset_env`, `get_env`, `say` and `die`.
- Produces:
  - `configure_access`: sets `YATO_ACCESS`, `YATO_DOMAIN`, `YATO_PUBLIC_ADDRESS` and `YATO_LAN_ADDRESS`, and prints the DNS instructions.
  - `configure_tls`: sets `YATO_TLS` and that mode's keys, then writes `caddy/Caddyfile`.
    - It sets `COMPOSE_PROFILES=caddy`, or unsets it for `proxy`.
    - It runs `ufw allow 80/tcp` and `ufw allow 443/tcp` when `ufw status` says `Status: active`.
  - `render_caddyfile`: prints the Caddyfile for the current answers.
  - `caa_allows DOMAIN ISSUER`: returns 0 if `ISSUER` may issue for `DOMAIN`. Otherwise it prints `<owner> <issuer>…`, where `<owner>` is the name holding the nearest CAA set.
  - `public_address`: from `--public-address`, else `curl -fsS "$YATO_MYIP"`.
  - `lan_address`: from `--lan-address`, else the `src` of `ip route get 1.1.1.1`.

- [ ] **Step 1: Write the failing tests.** The fake `curl` answers:
  - `$YATO_DOH?name=<n>&type=<t>` queries from fixtures named `<n>.<t>.json`, with `{"Status":0}` and no `Answer` when there's no fixture;
  - `$YATO_MYIP` with `203.0.113.7`.

  The fake `ip` prints `src 192.168.10.5` for `route get`, and an `-o addr` list without `203.0.113.7`.

  Cases:
  - **CAA:**
    - `ok "caa: a parent's record forbids Let's Encrypt, names it"`. With `school.edu.tw.CAA.json` answering `0 issue "digicert.com"`, `caa_allows judge.cs.school.edu.tw letsencrypt.org` fails and prints `school.edu.tw digicert.com`.
    - `ok "caa: the same record in RFC 3597 hex, is read the same"`. The answer's `data` is `\# 19 00 05 69 73 73 75 65 64 69 67 69 63 65 72 74 2e 63 6f 6d`. Resolvers differ here: Cloudflare is believed to use the hex form, which couldn't be checked from here. The `issue` value may also carry parameters after `;`, which are ignored.
    - `ok "caa: no record anywhere, allows any authority"`.
    - `ok "caa: allowed on the name itself, allows it"`, with `judge.example.edu.tw.CAA.json` answering `0 issue "letsencrypt.org"`.
  - **TLS choices:**
    - `refused "tls: auto with Let's Encrypt under that CAA, offers the ways out" "--acme-ca"`, run with `--yes --access both --domain judge.cs.school.edu.tw --tls auto`. The message names `digicert.com` and `school.edu.tw`, and suggests `--tls auto` with `--acme-ca`, or `--tls files`.
    - `refused "tls: internal for internet, is lan only" "--tls internal"`.
    - `ok "tls: lan without a domain, uses the LAN address"`. `YATO_DOMAIN` is empty, and the Caddyfile's site address is `192.168.10.5`.
    - `ok "tls: proxy on another machine, publishes the site to it"`. With `--proxy-address 10.0.0.2`, `TRUSTED_PROXIES` is `10.0.0.2`, `WEB_BIND` is `0.0.0.0`, and there's no `COMPOSE_PROFILES` line.
    - `ok "tls: proxy on this machine, keeps loopback"`. With `--proxy-address 127.0.0.1`, `WEB_BIND` is `127.0.0.1` and `TRUSTED_PROXIES` is unset.
    - `ok "tls: an EAB key, never reaches the Caddyfile"`. With `YATO_EAB_HMAC=s3cret`, the Caddyfile contains `{env.YATO_EAB_HMAC}` and not `s3cret`, and `.env.production` holds it.
  - **DNS instructions:**
    - `ok "dns: both, prints the public and school records"`. The output contains `judge.example.edu.tw A 203.0.113.7`, `judge.example.edu.tw A 192.168.10.5` and `nslookup judge.example.edu.tw`.
    - `ok "dns: public address on no interface, explains port forwarding"`. The output names ports 80 and 443 and `192.168.10.5`.
    - `ok "dns: public IPv6, adds an AAAA record"`, with the fake `ip -6 -o addr show scope global` listing `2001:db8::5`.
    - `ok "dns: waits until the name answers the public address"`. The fake DoH answers nothing at first, then `203.0.113.7`.
    - `ok "dns: --yes, skips the wait"`.
  - **Firewall:** `ok "firewall: active ufw, opens 80 and 443"`.
  - **In `caddyfile.test.sh`:** `ok "caddyfile: <mode>, validates"` for `auto` with Let's Encrypt, `auto` with `--acme-ca` and an EAB key, `files`, and `internal`.
- [ ] **Step 2:** Run `sh docker/install.test.sh`, then `sh docker/caddyfile.test.sh`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **The Caddyfile** has one site block for the domain, or the LAN address, with `reverse_proxy 127.0.0.1:<WEB_PORT>`, taking `WEB_PORT` from `get_env`.
    - `auto` with another authority adds the global options `acme_ca <url>` and `acme_eab { key_id <kid> mac_key {env.YATO_EAB_HMAC} }`.
    - `files` adds `tls <cert> <key>`.
    - `internal` adds `tls internal`, plus the global option `skip_install_trust`, since Caddy can't reach the host's trust store from a container. It also gets an `http://<name>` block that serves `/yato-ca.crt` from `/data/caddy/pki/authorities/local/root.crt` and redirects everything else to HTTPS. That block replaces Caddy's automatic redirect for the name.
  - **A `--domain` that is an IP address** counts as a `lan` install without a name. The site is served on that address, and no DNS records or `nslookup` check are printed. The release smoke test relies on this.
  - **DoH** is `curl -fsS -H 'accept: application/dns-json' "$YATO_DOH?name=<n>&type=<t>"`, parsed with `sed` (no `jq`).
  - **The CAA walk** drops one label at a time and stops at the first name with a CAA answer, or at the top-level domain.
  - **The DNS wait** polls every 10 seconds and says how to skip: press Enter, or Ctrl-C and re-run with `--yes`.
- [ ] **Step 4:** Run both test scripts. Expected: PASS.
- [ ] **Step 5:** Commit `feat(docker): the installer asks for access, DNS and TLS`.

### Task 4: Reloading Caddy when certificate files change

**Files:**
- Modify: `docker/install.sh`, `docker/install.test.sh`

**Interfaces:**
- Consumes: `YATO_TLS`, `YATO_CERT` and `YATO_KEY` from Task 3.
- Produces `write_units`. For `files`:
  - It sets `YATO_CERT_DIR` to the deepest directory holding the given paths and their `readlink -f` targets.
  - It writes `$YATO_SYSTEMD_DIR/yato-tls-reload.path`, with one `PathChanged=` per given path. These are the links, not their targets, since renewal tools replace the links.
  - It writes `yato-tls-reload.service`: `Type=oneshot`, with `ExecStart=/usr/bin/docker compose -f <dir>/yato/compose.prod.yaml --env-file <dir>/yato/.env.production exec -T caddy caddy reload --config /etc/caddy/Caddyfile --force`.
  - It runs `systemctl daemon-reload`, then `systemctl enable --now yato-tls-reload.path`.

  For every other mode, it unsets `YATO_CERT_DIR`. If the units exist from an earlier `files` install, it runs `systemctl disable --now yato-tls-reload.path` and removes both files.

- [ ] **Step 1: Write the failing tests:**
  - `ok "units: certbot paths, mount the directory holding the archive"`. The paths are `--cert /etc/letsencrypt/live/x/fullchain.pem --key /etc/letsencrypt/live/x/privkey.pem`, and the fake `readlink -f` maps `live/x/<f>.pem` to `archive/x/<f>1.pem`.
    - `YATO_CERT_DIR` is `/etc/letsencrypt`.
    - The path unit has `PathChanged=/etc/letsencrypt/live/x/fullchain.pem` and the same for `privkey.pem`.
  - `ok "units: plain files, mount their own directory"`. With `/srv/tls/a.crt` and `/srv/tls/a.key`, `YATO_CERT_DIR` is `/srv/tls`.
  - `ok "units: the reload is forced"`. The service's `ExecStart` ends in `--force`.
  - `ok "units: enabled with systemctl"`. The calls include `daemon-reload` and `enable --now yato-tls-reload.path`.
  - `ok "units: leaving files mode, removes them"`.
- [ ] **Step 2:** Run `sh docker/install.test.sh`. Expected: FAIL.
- [ ] **Step 3:** Implement `write_units`.
- [ ] **Step 4:** Run `sh docker/install.test.sh`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(docker): reload Caddy when certificate files change`.

### Task 5: Re-runs, the last screen, the release, and the docs

**Files:**
- Modify: `docker/install.sh`, `docker/install.test.sh`
- Modify: `docker/release.sh`, `docker/release.test.sh`
  - `bundle` also writes `$2/install.sh`, with `@VERSION@` replaced.
  - `publish` uploads it next to the bundle, in `gh release create` and in `gh release upload`. The release notes' install line becomes the `curl … | sh` command.
- Modify: `.github/workflows/release.yaml`, the bundle job's "Start the bundle as a server would" step
- Modify: `docs/getting-started.md`, `docs/diving-deeper/operating.md`, `docs/reference/configuration.md`, `README.md`

**Interfaces:**
- Consumes: everything above.
- Produces: `finish`, the last screen the spec lists.

- [ ] **Step 1: Write the failing tests:**
  - `ok "rerun: earlier answers, are the defaults"`. An existing `.env.production` has `YATO_DOMAIN="a.example"`, and the domain prompt shows `[a.example]`.
  - `ok "rerun: reminds to back up before upgrading"`. The reminder comes before `prod.sh` appears in `$tmp/calls`.
  - `ok "rerun: switching to proxy, removes the Caddy container"`. The calls include `compose … rm -sf caddy`, because turning a profile off doesn't stop its running container.
  - `ok "finish: internal, explains the CA certificate"`. The output has `http://192.168.10.5/yato-ca.crt` and the words `Group Policy`, `macOS` and `Linux`.
  - `ok "finish: every mode, says who becomes the owner and where the settings are"`. The output has `the first account becomes the site owner` and the path of `.env.production`.
  - `ok "finish: lan with a name, repeats the lab-machine check"`. The output has `nslookup judge.example.edu.tw`.
  - `ok "finish: proxy on another machine, warns the port is open"`. The output names port 3000 and says it is reachable from every network.
  - In `release.test.sh`:
    - `ok "bundle: writes install.sh for the version"`. `dist/install.sh` has `version=1.2.3` and no `@VERSION@`.
    - `ok "publish: uploads install.sh with the bundle"`. The fake `gh` records both paths.
- [ ] **Step 2:** Run both test scripts. Expected: the new cases FAIL.
- [ ] **Step 3: Implement.** The release workflow's start step keeps re-tagging the images.
  - It replaces the `sysctl`, `tar` and `prod.sh` lines with `sudo sh dist/install.sh --yes --bundle "dist/yato-v$VERSION.tar.gz" --dir "$RUNNER_TEMP" --site-name CI --access lan --domain "$(hostname -I | cut -d' ' -f1)" --tls internal`.
  - It then checks the running services from `$RUNNER_TEMP/yato` and expects 6, since Caddy is one now.
- [ ] **Step 4: Write the docs, then verify.**
  - `getting-started.md`: steps 1–2 become "run the installer", with a short walk through its questions. The manual bundle steps stay as a subsection.
  - `operating.md`: re-running to upgrade or change answers, and the certificate reload unit.
  - `configuration.md`: every installer key from Global Constraints.
  - `README.md`: the one-line install.

  Then run `sh docker/release.test.sh && sh docker/install.test.sh && sh docker/caddyfile.test.sh`. Expected: PASS. The workflow change is proven on the next tag.
- [ ] **Step 5:** Commit `feat(release): publish the interactive installer`.
