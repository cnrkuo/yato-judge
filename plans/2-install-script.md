# Quick Install Script Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One command installs a released YATO on a fresh Ubuntu or Debian server:
`curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sudo sh`.

**Architecture:** `docker/install.sh` is a POSIX `sh` script, released as an asset next to the bundle. `release.sh bundle` stamps it with the release version, so the `latest/download` URL always serves a script that knows which bundle to fetch. It:
- checks the machine;
- installs Docker from Docker's apt repository when missing;
- applies the Ubuntu 24.04+ kernel setting;
- unpacks the bundle into a directory and runs the bundle's own `docker/prod.sh`.

The release workflow's smoke test switches from unpacking by hand to running this script, so every release proves its installer.

**Tech Stack:** POSIX sh, GitHub Actions, the existing `docker/release.sh` and `docker/release.test.sh` style.

**Spec:** this file. Decisions taken on the owner's behalf:
- **Supported systems:** Ubuntu 22.04, 24.04 and 26.04, and Debian 12 and 13, on `x86_64` only, since the images are `linux/amd64`. Anything else is refused, with the list in the message.
- **Default location:** `/opt/yato`; the bundle unpacks to `/opt/yato/yato/`. `--dir DIR` changes it.
- **Existing installs:** an install that already has `.env.production` is upgraded only with `--upgrade`. The script reminds the operator to back up the database first.
- **Not in scope:** the TLS proxy, firewall, and creating the owner account. The script ends by printing those next steps.

## Global Constraints

- Root is required (`id -u` = 0). Otherwise the script stops with "Run it with sudo".
- Docker is installed exactly as Docker's apt instructions say: keyring at `/etc/apt/keyrings/docker.asc`, repository `https://download.docker.com/linux/<ubuntu|debian>`, and packages `docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin`.
- The kernel setting is the one in `docs/getting-started.md`: file `/etc/sysctl.d/99-yato.conf` containing `kernel.apparmor_restrict_unprivileged_userns = 0`, then `sysctl --system`. It applies to Ubuntu 24.04 and later only.
- Test hooks are environment variables, never flags:
  - `YATO_OS_RELEASE`, default `/etc/os-release`;
  - `YATO_SYSCTL_DIR`, default `/etc/sysctl.d`;
  - `YATO_RELEASES`, default `https://github.com/cnrkuo/yato-judge/releases/download`.
  Commands are faked through `PATH` in tests, as `docker/release.test.sh` already does.
- Every user-visible change gets a matching update in `docs/`.

## Review Focus

- **A server where Docker is installed but the Compose plugin isn't**, as with Docker from the distribution's own packages: the script must stop and name the missing piece, not install a second Docker. (Task 1 test.)
- **A rerun after a half-finished first install**, where the bundle is unpacked but `.env.production` was never written: it is not an upgrade, so it must proceed without `--upgrade`. (Task 1 test.)
- **`curl … | sudo sh` with no terminal**: the script must never prompt. (Task 1 test: it runs with stdin from `/dev/null` and completes.)
- **A failed download**, from a missing asset or no network: the script must stop before touching the install directory. (Task 1 test.)
- **Ubuntu 22.04**: no sysctl file is written. (Task 1 test.)

---

### Task 1: `docker/install.sh` and its tests

**Files:**
- Create: `docker/install.sh`
- Create: `docker/install.test.sh`, in the style of `docker/release.test.sh`: names read "subject: scenario, result", with `ok`, `refused` and `exits` helpers and a `$tmp` directory
- Modify: `.github/workflows/ci.yaml`, adding `- run: sh docker/install.test.sh` beside `sh docker/release.test.sh`

**Interfaces:**
- Produces:
  - `sh install.sh [--dir DIR] [--upgrade] [--bundle FILE]`. The version comes from the line `version=@VERSION@`, which `release.sh` replaces. `--bundle FILE` uses a local bundle instead of downloading `$YATO_RELEASES/v$version/yato-v$version.tar.gz`.
  - Exit status 0 on success, non-zero with a one-line `install: <reason>` on stderr otherwise.

- [ ] **Step 1: Write the failing tests** in `docker/install.test.sh`. Fixtures:
  - `os-release` files for `ID=ubuntu VERSION_ID="24.04" VERSION_CODENAME=noble`, `ubuntu 22.04 jammy`, `debian 12 bookworm` and `fedora 41`;
  - fake `id`, `uname`, `apt-get`, `curl`, `install`, `sysctl` and `docker` scripts on `PATH`, each appending its arguments to `$tmp/calls`;
  - a test bundle `yato-v1.2.3.tar.gz` holding `yato/docker/prod.sh`, which records `prod ran in <pwd>`.

  Run the script as `sed s/@VERSION@/1.2.3/ docker/install.sh > $tmp/install.sh`, then `sh $tmp/install.sh`. Cases:
  - `refused "install: as a normal user, asks for sudo" "Run it with sudo"`, with `id -u` printing 1000;
  - `refused "install: on Fedora, names the supported systems" "Ubuntu 22.04, 24.04, 26.04 or Debian 12, 13"`;
  - `refused "install: on aarch64, says x86_64 only" "x86_64"`;
  - `ok "install: without Docker, installs it from Docker's repository"`: `$tmp/calls` contains `apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin` and the source URL `https://download.docker.com/linux/ubuntu noble stable`;
  - `ok "install: with Docker and Compose, leaves Docker alone"`: no `apt-get install`;
  - `refused "install: Docker without Compose, names the plugin" "docker-compose-plugin"`, with fake `docker compose version` exiting 1;
  - `ok "install: on Ubuntu 24.04, sets the kernel setting"`: `$YATO_SYSCTL_DIR/99-yato.conf` holds the exact line and `sysctl --system` was called;
  - `ok "install: on Ubuntu 22.04 and Debian 12, sets nothing"`;
  - `ok "install: fresh, unpacks the bundle into --dir and runs its prod.sh"`: `prod ran in <dir>/yato`;
  - `refused "install: over an install, wants --upgrade" "--upgrade"`, with `<dir>/yato/.env.production` present;
  - `ok "install: --upgrade over an install, runs prod.sh"`;
  - `ok "install: an unpacked bundle without .env.production, is not an upgrade"`;
  - `refused "install: a failed download, touches nothing" "cannot download"`, with fake `curl` exiting 22; `<dir>` must not exist afterwards;
  - `ok "install: with stdin closed, never prompts"`: run with `< /dev/null`.
- [ ] **Step 2:** `sh docker/install.test.sh`. Expected: FAIL, because the script doesn't exist.
- [ ] **Step 3:** Write `docker/install.sh` in this order, with `set -eu` and a `die()` like `release.sh`'s:
  1. Parse arguments.
  2. Check root.
  3. Check `uname -m` = `x86_64`.
  4. Read `ID`, `VERSION_ID` and `VERSION_CODENAME` by sourcing `$YATO_OS_RELEASE` in a subshell, and check the supported list.
  5. Install Docker, or check `docker compose version`.
  6. Apply the sysctl setting for Ubuntu with `VERSION_ID` ≥ 24.04, comparing the major number.
  7. Download to a temporary file, or use `--bundle`.
  8. Check for an existing `.env.production` versus `--upgrade`.
  9. Run `mkdir -p "$dir"`, then `tar -xzf … -C "$dir"`.
  10. Run `sh "$dir/yato/docker/prod.sh"`.
  11. Print the next steps: the reverse proxy (link to `docs/getting-started.md#serving-the-site-through-tls`) and registering the owner at `/register`.

  The download happens before anything is written.
- [ ] **Step 4:** Run `sh docker/install.test.sh`, then `shellcheck docker/install.sh` if it's installed. Expected: all `ok`, exit 0.
- [ ] **Step 5:** Commit `feat(docker): install.sh for Ubuntu and Debian`.

### Task 2: Release it, and smoke-test the release through it

**Files:**
- Modify: `docker/release.sh`:
  - `bundle` also writes `$2/install.sh`, with `@VERSION@` replaced by the version;
  - `publish` uploads it beside the bundle, with `gh release create … "$2" "$(dirname "$2")/install.sh"`, and `gh release upload` likewise.
- Modify: `docker/release.test.sh`, adding bundle cases
- Modify: `.github/workflows/release.yaml`, in the bundle job's "Start the bundle as a server would" step
- Modify: `docs/getting-started.md` ("Running the script": the one-line install first), `README.md` ("From a release")

**Interfaces:**
- Consumes: Task 1's `install.sh` and its `--bundle` and `--dir` flags.
- Produces: release assets `yato-vX.Y.Z.tar.gz` and `install.sh`.

- [ ] **Step 1: Write the failing tests** in `release.test.sh`:
  - `ok "bundle: writes install.sh for the version"`: `dist/install.sh` contains `version=1.2.3` and no `@VERSION@`;
  - `ok "publish: uploads install.sh with the bundle"`: the fake `gh` records both paths.

  If an existing bundle case lists the exact files in `dist/`, add `install.sh` to it.
- [ ] **Step 2:** `sh docker/release.test.sh`. Expected: the two new cases FAIL.
- [ ] **Step 3:** Implement. In `release.yaml`, replace the manual `tar -xzf … && cd … && sh docker/prod.sh` with `sudo sh dist/install.sh --bundle "dist/yato-v$VERSION.tar.gz" --dir "$RUNNER_TEMP"`. Run the five-services check from `$RUNNER_TEMP/yato`. Keep the explicit `sysctl -w` line: it's harmless, and it documents why the runner needs it. Update the docs:

  ```bash
  curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sudo sh
  ```

  Document the options with `sh -s -- --dir /srv/yato`, and `--upgrade`.
- [ ] **Step 4:** Run `sh docker/release.test.sh && sh docker/install.test.sh`. Expected: PASS. The release workflow is verified on the next tag. A `workflow_dispatch` dry run can't publish, so don't add one.
- [ ] **Step 5:** Commit `feat(release): publish install.sh and smoke-test releases through it`.
