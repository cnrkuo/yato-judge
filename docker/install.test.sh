#!/bin/sh
# Tests docker/install.sh, the installer's helpers, and prod.sh --env-only.
#   sh docker/install.test.sh
# Names read "subject: scenario, result". Fake commands on PATH record their
# arguments in $calls; the bundle under test is the real release bundle.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
failed=0

pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; cat "$tmp/out"; failed=1; }
ok() { # ok <name> <command…>: the command succeeds
  name=$1; shift
  if "$@" > "$tmp/out" 2>&1; then pass "$name"; else fail "$name"; fi
}
exits() { # exits <name> <status> <command…>: exactly this status
  name=$1 want=$2 got=0; shift 2
  "$@" > "$tmp/out" 2>&1 || got=$?
  if [ "$got" = "$want" ]; then pass "$name"; else fail "$name (status $got)"; fi
}
refused() { # refused <name> <message> <command…>: fails, and says why
  name=$1 message=$2; shift 2
  if ! "$@" > "$tmp/out" 2>&1 && grep -qF -- "$message" "$tmp/out"; then pass "$name"; else fail "$name"; fi
}
refused_and() { # refused_and <name> <message> <check> <command…>: fails, says why, and passes <check>
  name=$1 message=$2 check=$3; shift 3
  if ! "$@" > "$tmp/out" 2>&1 && grep -qF -- "$message" "$tmp/out" && "$check"; then pass "$name"; else fail "$name"; fi
}
refused_with() { # refused_with <name> <command> <message…>: fails, and names every message
  name=$1 cmd=$2; shift 2
  if "$cmd" > "$tmp/out" 2>&1; then fail "$name"; return; fi
  for message in "$@"; do
    grep -qF -- "$message" "$tmp/out" || { fail "$name"; return; }
  done
  pass "$name"
}

# ---------------------------------------------------------- the script and bundle
bundle=$tmp/dist/yato-v1.2.3.tar.gz
sh docker/release.sh bundle 1.2.3 "$tmp/dist" > /dev/null
sed 's/@VERSION@/1.2.3/' docker/install.sh > "$tmp/install.sh"
load_installer() { sed '$d' "$tmp/install.sh" > "$tmp/lib.sh"; }

# ------------------------------------------------------------------ fake commands
mkdir -p "$tmp/bin"
cat > "$tmp/bin/id" <<'STUB'
#!/bin/sh
[ "$1" = -u ] && { echo 1000; exit 0; }
echo 1000
STUB
cat > "$tmp/bin/uname" <<'STUB'
#!/bin/sh
if [ -f "$CASE/arch" ]; then cat "$CASE/arch"; else echo x86_64; fi
STUB
cat > "$tmp/bin/sudo" <<'STUB'
#!/bin/sh
# Logs what it was asked to do. Writes under /etc stay in the case directory,
# so the tests never touch the machine; everything else runs for real.
echo "sudo $*" >> "$CALLS"
export AS_ROOT=1
case "$1" in
  tee|chmod)
    case " $* " in *" /etc/"*)
      if [ "$1" = tee ]; then cat >> "$CASE/etc-tee"; fi
      exit 0
    esac ;;
  install|mkdir)
    case " $* " in *" /etc/"*) exit 0 ;; esac ;;
esac
exec "$@"
STUB
cat > "$tmp/bin/docker" <<'STUB'
#!/bin/sh
echo "docker $*" >> "$CALLS"
[ -z "${LOG:-}" ] || echo "docker $*" >> "$LOG"
[ ! -f "$CASE/no-docker" ] || [ -f "$CASE/docker-installed" ] || exit 127
if [ -f "$CASE/no-compose" ] && [ "$1 $2" = "compose version" ]; then exit 1; fi
case "$1 $2" in
  "volume ls") [ -z "${DOCKER_FAILS:-}" ] || exit 1; echo "${VOLUME:-}" ;;
  "image inspect") echo "YATO_VERSION=${STAMP:-}" ;;
esac
case " $* " in
  *" up -d "*) [ ! -f "$CASE/unhealthy" ] || { echo "container yato-judge-1 is unhealthy" >&2; exit 1; } ;;
esac
STUB
cat > "$tmp/bin/apt-get" <<'STUB'
#!/bin/sh
echo "apt-get $*" >> "$CALLS"
case "$*" in *docker-ce*) : > "$CASE/docker-installed" ;; esac
STUB
cat > "$tmp/bin/git" <<'STUB'
#!/bin/sh
exit 1
STUB
cat > "$tmp/bin/sysctl" <<'STUB'
#!/bin/sh
echo "sysctl $*" >> "$CALLS"
STUB
cat > "$tmp/bin/ufw" <<'STUB'
#!/bin/sh
echo "ufw $*" >> "$CALLS"
# The real one answers nobody but root.
[ -n "${AS_ROOT:-}" ] || { echo "ERROR: You need to be root to run this script" >&2; exit 1; }
if [ "$1" = status ]; then
  if [ -f "$CASE/ufw-active" ]; then echo "Status: active"; else echo "Status: inactive"; fi
fi
STUB
cat > "$tmp/bin/systemctl" <<'STUB'
#!/bin/sh
echo "systemctl $*" >> "$CALLS"
STUB
cat > "$tmp/bin/sleep" <<'STUB'
#!/bin/sh
echo "sleep $*" >> "$CALLS"
STUB
cat > "$tmp/bin/ip" <<'STUB'
#!/bin/sh
echo "ip $*" >> "$CALLS"
case "$*" in
  "-6 "*)
    [ -f "$CASE/ip6" ] && cat "$CASE/ip6" ;;
  "route get "*)
    echo "1.1.1.1 via 192.168.1.1 dev eth0 src 192.168.10.5 uid 0" ;;
  "-o addr"*|-o\ addr*)
    if [ -f "$CASE/ipaddr" ]; then cat "$CASE/ipaddr"; else
      echo "1: lo    inet 127.0.0.1/8 scope host lo"
      echo "2: eth0    inet 192.168.10.5/24 brd 192.168.10.255 scope global eth0"
    fi ;;
esac
STUB
cat > "$tmp/bin/curl" <<'STUB'
#!/bin/sh
echo "curl $*" >> "$CALLS"
[ -f "$CASE/curl-fails" ] && exit 22
url=
while [ $# -gt 0 ]; do
  case $1 in
    -o|-H) shift 2 ;;
    -*) shift ;;
    *) url=$1; shift ;;
  esac
done
case "$url" in
  "$YATO_MYIP") echo 203.0.113.7 ;;
  "$YATO_DOH"*)
    q=${url#*\?}
    name=$(printf '%s' "$q" | sed -n 's/^name=\([^&]*\).*/\1/p')
    type=$(printf '%s' "$q" | sed -n 's/.*&type=\([^&]*\).*/\1/p')
    f="$CASE/doh/$name.$type.json"
    qf="$CASE/doh/$name.$type.queue"
    if [ -f "$f" ]; then cat "$f"
    elif [ -f "$qf" ]; then head -n 1 "$qf"; sed -i '1d' "$qf"
    else printf '{"Status":0}' ; fi ;;
  *) printf 'fake-answer' ;;
esac
STUB
chmod +x "$tmp/bin"/*

# ------------------------------------------------------------------ test setup
os_release() { # os_release <dir> <id> <version> <codename> [arch]
  d=$1
  mkdir -p "$d"
  printf 'ID=%s\nVERSION_ID="%s"\nVERSION_CODENAME=%s\n' "$2" "$3" "$4" > "$d/os-release"
}

new_case() { # new_case <name>: a fresh install directory and fixtures
  c=$tmp/cases/$1
  rm -rf "$c"
  mkdir -p "$c/doh" "$c/sysctl" "$c/systemd"
  : > "$c/calls"
  os_release "$c" ubuntu 24.04 noble
}

run_with() { # run_with <case dir> <terminal> <command…>: with the fake commands and that case's fixtures
  d=$1 tty=$2; shift 2
  env CALLS="$d/calls" CASE="$d" LOG="$d/log" \
    YATO_OS_RELEASE="$d/os-release" \
    YATO_SYSCTL_DIR="$d/sysctl" YATO_SYSTEMD_DIR="$d/systemd" \
    YATO_RELEASES="https://releases.test/download" \
    YATO_DOH="https://doh.test/dns-query" YATO_MYIP="https://ip.test" \
    YATO_TTY="$tty" SHELL=/bin/sh PATH="$tmp/bin:/usr/bin:/bin" \
    "$@"
}

run_at() { # run_at <case dir> <installer arguments…>
  d=$1; shift
  [ -f "$d/tty" ] && tty=$d/tty || tty=/nonexistent
  run_with "$d" "$tty" sh "$tmp/install.sh" "$@"
}

install() { run_at "$c" --dir "$c/opt" --bundle "$bundle" "$@"; }
quiet() { install --yes --site-name Test --access lan --tls internal "$@"; }

# A file stands in for the terminal in most cases. It cannot show what only a
# terminal does: refuse a background reader, or be missing although /dev/tty
# looks readable. These two use the real thing, and give up on a run that hangs.
# On a terminal the script comes through a pipe, as from curl.
on_terminal() { # on_terminal <typed text> <installer arguments…>
  typed=$1; shift
  printf '%b' "$typed" | run_with "$c" /dev/tty timeout 15 \
    script -qec "cat $tmp/install.sh | sh -s -- --dir $c/opt --bundle $bundle $*" /dev/null
}
without_terminal() { # without_terminal <installer arguments…>
  run_with "$c" /dev/tty setsid -w timeout 15 sh "$tmp/install.sh" --dir "$c/opt" --bundle "$bundle" "$@"
}

# ---------------------------------------------------------------- supported systems
system_passes() {
  for spec in "ubuntu 22.04 jammy" "ubuntu 24.04 noble" "ubuntu 26.04 resolute" \
              "debian 12 bookworm" "debian 13 trixie"; do
    # shellcheck disable=SC2086
    set -- $spec
    new_case "os-$1-$2"
    os_release "$c" "$1" "$2" "$3"
    quiet || return 1
  done
}

fedora_refused() {
  new_case fedora
  os_release "$c" fedora 41 ""
  quiet
}

aarch64_refused() {
  new_case aarch64
  load_installer
  (
    YATO_OS_RELEASE="$c/os-release"
    export YATO_OS_RELEASE
    . "$tmp/lib.sh"
    machine() { echo aarch64; }
    check_system
  )
}

privilege_refused() {
  new_case privilege
  mkdir -p "$c/min"
  printf '#!/bin/sh\necho 1000\n' > "$c/min/id"
  chmod +x "$c/min/id"
  env PATH="$c/min" /bin/sh "$tmp/install.sh" --dir "$c/opt" --bundle "$bundle" \
    --yes --site-name Test --access lan --tls internal
}

ok "system: Ubuntu 22.04, 24.04, 26.04 and Debian 12, 13 pass" system_passes
refused "system: Fedora 41, lists the supported systems" "supported: Ubuntu 22.04" fedora_refused
refused "system: aarch64, says x86_64" "on aarch64" aarch64_refused
refused "privileges: a user without sudo, says how" "run it as root or install sudo" privilege_refused

# ------------------------------------------------------------------------- kernel
kernel_written() {
  new_case kernel
  quiet
  [ "$(cat "$c/sysctl/99-yato.conf")" = 'kernel.apparmor_restrict_unprivileged_userns = 0' ] &&
    grep -q 'sysctl --system' "$c/calls"
}

kernel_untouched() {
  for spec in "ubuntu 22.04 jammy" "debian 12 bookworm"; do
    # shellcheck disable=SC2086
    set -- $spec
    new_case "kernel-$1-$2"
    os_release "$c" "$1" "$2" "$3"
    quiet || return 1
    [ ! -e "$c/sysctl/99-yato.conf" ] || return 1
    ! grep -q 'sysctl --system' "$c/calls" || return 1
  done
}

ok "kernel: Ubuntu 24.04, writes the setting" kernel_written
ok "kernel: Ubuntu 22.04 and Debian 12, write nothing" kernel_untouched

# ------------------------------------------------------------------------- docker
docker_installed() {
  new_case docker-install
  : > "$c/no-docker"
  quiet
}

docker_from_repo() {
  docker_installed &&
    grep -q '/etc/apt/keyrings/docker.asc' "$c/calls" &&
    grep -q 'https://download.docker.com/linux/ubuntu noble stable' "$c/etc-tee" &&
    grep -q 'apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin' "$c/calls"
}

compose_missing_refused() {
  new_case compose-missing
  : > "$c/no-compose"
  quiet
}

ok "docker: missing, installs from Docker's repository" docker_from_repo
refused "docker: without Compose, names the plugin" "docker-compose-plugin" compose_missing_refused

# ----------------------------------------------------------------------- download
download_refused() {
  new_case download
  : > "$c/curl-fails"
  run_at "$c" --dir "$c/opt" --yes --site-name Test --access lan --tls internal
}

download_touches_nothing() { [ ! -e "$c/opt" ]; }

refused_and "download: fails, touches nothing" "cannot download" download_touches_nothing download_refused

# ------------------------------------------------------------------------ prompts
no_terminal_refused() {
  new_case no-terminal
  run_at "$c" --dir "$c/opt" --bundle "$bundle" --access lan --tls internal
}

yes_takes_defaults() {
  new_case yes-defaults
  install --yes --access lan --tls internal &&
    grep -qx 'SITE_NAME="YATO Judge"' "$c/opt/yato/.env.production"
}

refused "prompts: no terminal, names the flag" "pass --site-name" no_terminal_refused
ok "prompts: --yes, takes the defaults" yes_takes_defaults

# ------------------------------------------------------------------------ set_env
odd_site_name() {
  load_installer
  printf 'services:\n  web:\n    image: busybox\n' > "$tmp/base.yaml"
  (
    . "$tmp/lib.sh"
    sudo=
    env_file=$tmp/odd.env
    rm -f "$env_file"
    printf 'POSTGRES_PASSWORD=t\n' > "$env_file"
    set_env SITE_NAME '北一女 "Judge" $1 it'"'"'s # \x'
  ) &&
    docker compose -f "$tmp/base.yaml" --env-file "$tmp/odd.env" config --environment |
      grep -qxF 'SITE_NAME=北一女 "Judge" $1 it'"'"'s # \x'
}

secrets_untouched() {
  load_installer
  printf '%s\n' POSTGRES_PASSWORD=a RABBITMQ_PASSWORD=b SESSION_SECRET=c \
    PROXY_SECRET=d JUDGE_TOKEN=e > "$tmp/secret.env"
  sed -n '/^POSTGRES_PASSWORD=\|^RABBITMQ_PASSWORD=\|^SESSION_SECRET=\|^PROXY_SECRET=\|^JUDGE_TOKEN=/p' \
    "$tmp/secret.env" > "$tmp/secret.before"
  (
    . "$tmp/lib.sh"
    sudo=
    env_file=$tmp/secret.env
    set_env SITE_NAME x
    set_env YATO_ACCESS lan
    unset_env SESSION_SECRET
  ) || return 1
  sed -n '/^POSTGRES_PASSWORD=\|^RABBITMQ_PASSWORD=\|^SESSION_SECRET=\|^PROXY_SECRET=\|^JUDGE_TOKEN=/p' \
    "$tmp/secret.env" | grep -v '^SESSION_SECRET=' > "$tmp/secret.after"
  grep -v '^SESSION_SECRET=' "$tmp/secret.before" | diff - "$tmp/secret.after"
}

ok "set_env: an odd site name, reaches Compose exactly" odd_site_name
ok "set_env: leaves the secrets alone" secrets_untouched

# ------------------------------------------------------------------ prod.sh --env-only
prod_env_only() {
  new_case env-only
  env CALLS="$c/calls" CASE="$c" ENV_FILE="$c/env" PATH="$tmp/bin:/usr/bin:/bin" \
    sh docker/prod.sh --env-only &&
    [ -s "$c/env" ] && grep -q 'docker volume ls' "$c/calls" && ! grep -q 'compose' "$c/calls"
}

ok "prod.sh: --env-only, writes the file and starts nothing" prod_env_only

# ------------------------------------------------------------------- half the script
half_runs_nothing() {
  new_case half
  half=$(( $(wc -l < docker/install.sh) / 2 ))
  head -n "$half" docker/install.sh |
    env CALLS="$c/calls" CASE="$c" PATH="$tmp/bin:/usr/bin:/bin" sh > /dev/null 2>&1 || true
  [ ! -s "$c/calls" ]
}

ok "load: half the script, runs nothing" half_runs_nothing

# --------------------------------------------------------------------------- CAA
caa_fixture() { # caa_fixture <case> <name> <quoted JSON data>
  mkdir -p "$1/doh"
  printf '{"Status":0,"Answer":[{"name":"%s.","type":257,"TTL":300,"data":%s}]}\n' "$2" "$3" > "$1/doh/$2.CAA.json"
}

caa_call() { # caa_call <domain> <issuer>: caa_allows with this case's DoH fixtures
  (
    PATH=$tmp/bin:/usr/bin:/bin
    CASE=$c
    YATO_DOH=https://doh.test/dns-query
    export PATH CASE YATO_DOH
    . "$tmp/lib.sh"
    caa_allows "$@"
  )
}

caa_parent_refused() {
  new_case caa-parent
  caa_fixture "$c" school.edu.tw '"0 issue \"digicert.com\""'
  if out=$(caa_call judge.cs.school.edu.tw letsencrypt.org); then return 1; fi
  [ "$out" = "school.edu.tw digicert.com" ]
}

caa_hex_refused() {
  new_case caa-hex
  caa_fixture "$c" school.edu.tw '"\\# 19 00 05 69 73 73 75 65 64 69 67 69 63 65 72 74 2e 63 6f 6d"'
  if out=$(caa_call judge.cs.school.edu.tw letsencrypt.org); then return 1; fi
  [ "$out" = "school.edu.tw digicert.com" ]
}

caa_none() {
  new_case caa-none
  caa_call judge.example.edu.tw letsencrypt.org
}

caa_self_allows() {
  new_case caa-self
  caa_fixture "$c" judge.example.edu.tw '"0 issue \"letsencrypt.org; validationmethods=dns-01\""'
  caa_call judge.example.edu.tw letsencrypt.org
}

ok "caa: a parent's record forbids Let's Encrypt, names it" caa_parent_refused
ok "caa: the same record in RFC 3597 hex, is read the same" caa_hex_refused
caa_issuewild_ignored() {
  new_case caa-wild
  mkdir -p "$c/doh"
  printf '%s\n' '{"Status":0,"Answer":[{"name":"judge.example.edu.tw.","type":257,"TTL":300,"data":"0 issue \"digicert.com\""},{"name":"judge.example.edu.tw.","type":257,"TTL":300,"data":"0 issuewild \"letsencrypt.org\""}]}' \
    > "$c/doh/judge.example.edu.tw.CAA.json"
  # issuewild covers wildcard certificates only; this one is not.
  if out=$(caa_call judge.example.edu.tw letsencrypt.org); then return 1; fi
  case $out in *digicert.com*) ;; *) return 1 ;; esac
}

caa_issuewild_only() {
  new_case caa-wild-only
  caa_fixture "$c" judge.example.edu.tw '"0 issuewild \"digicert.com\""'
  # With no issue record, any authority may issue a certificate for the name itself.
  caa_call judge.example.edu.tw letsencrypt.org
}

ok "caa: no record anywhere, allows any authority" caa_none
ok "caa: issuewild does not allow a non-wildcard certificate" caa_issuewild_ignored
ok "caa: only issuewild records, still allow a non-wildcard certificate" caa_issuewild_only
ok "caa: allowed on the name itself, allows it" caa_self_allows

# ----------------------------------------------------------------------- TLS choices
tls_caa_refused() {
  new_case tls-caa
  caa_fixture "$c" school.edu.tw '"0 issue \"digicert.com\""'
  run_at "$c" --dir "$c/opt" --bundle "$bundle" --yes --site-name Test --access both \
    --domain judge.cs.school.edu.tw --tls auto
}

internal_internet_refused() {
  new_case tls-internal
  run_at "$c" --dir "$c/opt" --bundle "$bundle" --yes --site-name Test --access both \
    --domain judge.example.edu.tw --tls internal
}

lan_uses_address() {
  new_case lan-address
  quiet &&
    grep -q '^192.168.10.5 {' "$c/opt/yato/caddy/Caddyfile" &&
    grep -qx 'YATO_DOMAIN=""' "$c/opt/yato/.env.production"
}

proxy_remote() {
  new_case proxy-remote
  install --yes --site-name Test --access lan --tls proxy --proxy-address 10.0.0.2 &&
    grep -qx 'TRUSTED_PROXIES="10.0.0.2"' "$c/opt/yato/.env.production" &&
    grep -qx 'WEB_BIND="0.0.0.0"' "$c/opt/yato/.env.production" &&
    ! grep -q '^COMPOSE_PROFILES=' "$c/opt/yato/.env.production"
}

proxy_local() {
  new_case proxy-local
  install --yes --site-name Test --access lan --tls proxy --proxy-address 127.0.0.1 &&
    grep -qx 'WEB_BIND="127.0.0.1"' "$c/opt/yato/.env.production" &&
    ! grep -q '^TRUSTED_PROXIES=' "$c/opt/yato/.env.production"
}

# A stty that records its use, so the test can see echo go off and come back.
cat > "$tmp/bin/stty" <<'STUB'
#!/bin/sh
echo "stty $*" >> "$CALLS"
STUB
chmod +x "$tmp/bin/stty"

eab_prompt_hides_typing() {
  new_case eab-hide
  printf 's3cret\n' > "$c/tty"
  # The fake terminal is a file read afresh each time, so the HMAC is the only prompt.
  install --site-name Test --access internet --domain judge.example.edu.tw --tls auto \
    --acme-ca https://acme.test/directory --eab-kid kid1 < /dev/null > /dev/null 2>&1 || return 1
  grep -qx 'YATO_EAB_HMAC="s3cret"' "$c/opt/yato/.env.production" &&
    off=$(grep -n '^stty -echo' "$c/calls" | cut -d: -f1 | head -1) &&
    on=$(grep -n '^stty echo' "$c/calls" | cut -d: -f1 | head -1) &&
    [ "$off" -lt "$on" ]
}

public_lookup_down_asks() {
  new_case lookup-down
  : > "$c/curl-fails"
  printf '198.51.100.9\n' > "$c/tty"
  mkdir -p "$c/srv/tls"
  : > "$c/srv/tls/a.crt"
  : > "$c/srv/tls/a.key"
  # The fake terminal is a file read afresh each time, so the public address is the only prompt.
  install --site-name Test --access internet --lan-address 10.0.0.5 --domain judge.example.edu.tw \
    --tls files --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" < /dev/null > /dev/null 2>&1 &&
    grep -qx 'YATO_PUBLIC_ADDRESS="198.51.100.9"' "$c/opt/yato/.env.production"
}

eab_key() {
  new_case eab
  export YATO_EAB_HMAC=s3cret
  if install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls auto \
    --acme-ca https://acme.test/directory --eab-kid kid1; then st=0; else st=1; fi
  unset YATO_EAB_HMAC
  [ "$st" = 0 ] &&
    grep -qF '{env.YATO_EAB_HMAC}' "$c/opt/yato/caddy/Caddyfile" &&
    ! grep -qF 's3cret' "$c/opt/yato/caddy/Caddyfile" &&
    grep -qx 'YATO_EAB_HMAC="s3cret"' "$c/opt/yato/.env.production"
}

eab_empty_answer() {
  new_case eab-empty
  # The name resolves already, so the HMAC is the only prompt.
  printf '{"Status":0,"Answer":[{"name":"judge.example.edu.tw.","type":1,"TTL":60,"data":"203.0.113.7"}]}\n' \
    > "$c/doh/judge.example.edu.tw.A.json"
  on_terminal '\ns3cret\n' --site-name Test --access internet --domain judge.example.edu.tw --tls auto \
    --public-address 203.0.113.7 --lan-address 192.168.10.5 --acme-ca https://acme.test/directory --eab-kid kid1 &&
    grep -qx 'YATO_EAB_HMAC="s3cret"' "$c/opt/yato/.env.production"
}

refused_with "tls: auto with Let's Encrypt under that CAA, offers the ways out" tls_caa_refused \
  "digicert.com" "school.edu.tw" "--acme-ca" "--tls files"
refused "tls: internal for internet, is lan only" "--tls internal" internal_internet_refused
ok "tls: lan without a domain, uses the LAN address" lan_uses_address
ok "tls: proxy on another machine, publishes the site to it" proxy_remote
ok "tls: proxy on this machine, keeps loopback" proxy_local
ok "tls: an EAB key, never reaches the Caddyfile" eab_key
ok "address: the public lookup is down, asks for it instead" public_lookup_down_asks
ok "tls: the EAB HMAC prompt, does not echo the typing" eab_prompt_hides_typing
ok "tls: an empty EAB HMAC, is asked for again" eab_empty_answer

# ------------------------------------------------------------------ DNS instructions
dns_both() {
  new_case dns-both
  out=$(install --yes --site-name Test --access both --domain judge.example.edu.tw --tls auto 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'judge.example.edu.tw A 203.0.113.7' &&
    printf '%s\n' "$out" | grep -qF 'judge.example.edu.tw A 192.168.10.5' &&
    printf '%s\n' "$out" | grep -qF 'nslookup judge.example.edu.tw'
}

dns_forwarding() {
  new_case dns-forwarding
  out=$(install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls auto 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF '80' &&
    printf '%s\n' "$out" | grep -qF '443' &&
    printf '%s\n' "$out" | grep -qF '192.168.10.5'
}

dns_ipv6() {
  new_case dns-ipv6
  echo '2: eth0    inet6 2001:db8::5/64 scope global' > "$c/ip6"
  out=$(install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls auto 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'judge.example.edu.tw AAAA 2001:db8::5'
}

dns_waits() {
  new_case dns-wait
  : > "$c/tty"
  printf '{"Status":0}\n{"Status":0,"Answer":[{"name":"judge.example.edu.tw.","type":1,"TTL":60,"data":"203.0.113.7"}]}\n' \
    > "$c/doh/judge.example.edu.tw.A.queue"
  install --site-name Test --access internet --domain judge.example.edu.tw \
    --public-address 203.0.113.7 --lan-address 192.168.10.5 --tls auto &&
    [ "$(grep -c 'type=A' "$c/calls")" -ge 2 ]
}

dns_skip() {
  new_case dns-skip
  install --yes --site-name Test --access internet --domain judge.example.edu.tw \
    --public-address 203.0.113.7 --lan-address 192.168.10.5 --tls auto &&
    ! grep -q '^sleep' "$c/calls"
}

ok "dns: both, prints the public and school records" dns_both
ok "dns: public address on no interface, explains port forwarding" dns_forwarding
ok "dns: public IPv6, adds an AAAA record" dns_ipv6
ok "dns: waits until the name answers the public address" dns_waits
ok "dns: --yes, skips the wait" dns_skip

# Every answer comes from a flag, so only the wait reads the terminal.
unresolved() { "$@" --site-name Test --access internet --domain judge.example.edu.tw \
  --public-address 203.0.113.7 --lan-address 192.168.10.5 --tls proxy --proxy-address 127.0.0.1; }

dns_enter() {
  new_case dns-enter
  unresolved on_terminal '\n'
}

dns_no_terminal() {
  new_case dns-no-terminal
  unresolved without_terminal
}

ok "dns: Enter on a terminal, skips the wait" dns_enter
ok "dns: no terminal to press Enter on, does not wait" dns_no_terminal

# -------------------------------------------------------------------------- firewall
firewall_open() {
  new_case firewall
  : > "$c/ufw-active"
  quiet &&
    grep -q 'ufw allow 80/tcp' "$c/calls" &&
    grep -q 'ufw allow 443/tcp' "$c/calls"
}

ok "firewall: active ufw, opens 80 and 443" firewall_open

# -------------------------------------------------------------------------- units
tls_pair() { # tls_pair <dir>: a certificate and key with different content
  mkdir -p "$1"
  printf 'certificate\n' > "$1/a.crt"
  printf 'private key\n' > "$1/a.key"
}

copied() { # copied <case dir>: the two files, with the certificate's content and modes
  [ "$(cat "$c/opt/yato/caddy/certs/cert.pem")" = certificate ] &&
    [ "$(cat "$c/opt/yato/caddy/certs/key.pem")" = 'private key' ] &&
    [ "$(stat -c %a "$c/opt/yato/caddy/certs/cert.pem")" = 644 ] &&
    [ "$(stat -c %a "$c/opt/yato/caddy/certs/key.pem")" = 600 ]
}

certbot_units() {
  new_case units-certbot
  mkdir -p "$c/letsencrypt/archive/x" "$c/letsencrypt/live/x"
  printf 'certificate\n' > "$c/letsencrypt/archive/x/fullchain1.pem"
  printf 'private key\n' > "$c/letsencrypt/archive/x/privkey1.pem"
  ln -s ../../archive/x/fullchain1.pem "$c/letsencrypt/live/x/fullchain.pem"
  ln -s ../../archive/x/privkey1.pem "$c/letsencrypt/live/x/privkey.pem"
  install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls files \
    --cert "$c/letsencrypt/live/x/fullchain.pem" --key "$c/letsencrypt/live/x/privkey.pem" &&
    copied &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production" &&
    grep -qF 'tls /certs/cert.pem /certs/key.pem' "$c/opt/yato/caddy/Caddyfile" &&
    # A renewal swaps the live/ symlinks and writes new archive/ files; a watch on a symlink
    # keeps following the old target, so the directories are watched instead.
    grep -qx "PathChanged=$c/letsencrypt/live/x" "$c/systemd/yato-tls-reload.path" &&
    grep -qx "PathChanged=$c/letsencrypt/archive/x" "$c/systemd/yato-tls-reload.path" &&
    ! grep -q "PathChanged=.*\.pem" "$c/systemd/yato-tls-reload.path" &&
    grep -qxF "ExecStartPre=/usr/bin/install -m 0644 \"$c/letsencrypt/live/x/fullchain.pem\" $c/opt/yato/caddy/certs/cert.pem" \
      "$c/systemd/yato-tls-reload.service" &&
    grep -qxF "ExecStartPre=/usr/bin/install -m 0600 \"$c/letsencrypt/live/x/privkey.pem\" $c/opt/yato/caddy/certs/key.pem" \
      "$c/systemd/yato-tls-reload.service"
}

plain_units() {
  new_case units-plain
  tls_pair "$c/srv/tls"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" &&
    copied &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production" &&
    [ "$(grep -c '^PathChanged=' "$c/systemd/yato-tls-reload.path")" = 1 ] &&
    grep -qx "PathChanged=$c/srv/tls" "$c/systemd/yato-tls-reload.path"
}

relative_units() {
  new_case units-relative
  tls_pair "$c/tls"
  ( cd "$c/tls" && install --yes --site-name Test --access lan --tls files --cert a.crt --key ./a.key ) &
  pid=$!
  ( sleep 20; kill "$pid" 2> /dev/null ) &
  dog=$!
  wait "$pid" && st=0 || st=1
  kill "$dog" 2> /dev/null
  [ "$st" = 0 ] &&
    copied &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production" &&
    grep -qx "YATO_CERT=\"$c/tls/a.crt\"" "$c/opt/yato/.env.production" &&
    grep -qx "YATO_KEY=\"$c/tls/a.key\"" "$c/opt/yato/.env.production"
}

split_dirs() {
  new_case units-split
  mkdir -p "$c/home/u" "$c/etc/k"
  printf 'certificate\n' > "$c/home/u/cert.pem"
  printf 'private key\n' > "$c/etc/k/key.pem"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/home/u/cert.pem" --key "$c/etc/k/key.pem" &&
    copied &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production" &&
    grep -qF 'tls /certs/cert.pem /certs/key.pem' "$c/opt/yato/caddy/Caddyfile" &&
    grep -qF './caddy/certs:/certs:ro' compose.prod.yaml &&
    ! grep -q 'YATO_CERT_DIR\|no-certs' compose.prod.yaml
}

forced_reload() {
  new_case units-force
  tls_pair "$c/srv/tls"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" &&
    grep -q '^ExecStart=.*caddy reload --config /etc/caddy/Caddyfile --force$' \
      "$c/systemd/yato-tls-reload.service"
}

enabled_units() {
  new_case units-enable
  tls_pair "$c/srv/tls"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" &&
    grep -q 'systemctl daemon-reload' "$c/calls" &&
    grep -q 'systemctl enable --now yato-tls-reload.path' "$c/calls"
}

leaving_files() {
  new_case units-leave
  tls_pair "$c/srv/tls"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" || return 1
  : > "$c/calls"
  install --yes --site-name Test --access lan --tls internal &&
    [ ! -e "$c/opt/yato/caddy/certs/cert.pem" ] &&
    [ ! -e "$c/opt/yato/caddy/certs/key.pem" ] &&
    [ ! -e "$c/systemd/yato-tls-reload.path" ] &&
    [ ! -e "$c/systemd/yato-tls-reload.service" ] &&
    grep -q 'systemctl disable --now yato-tls-reload.path' "$c/calls"
}

upgrading_clears_cert_dir() {
  new_case units-upgrade-cert-dir
  quiet || return 1
  printf 'YATO_CERT_DIR="/etc/letsencrypt"\n' >> "$c/opt/yato/.env.production"
  install --yes --site-name Test --access lan --tls internal &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production"
}

ok "units: certbot paths, copy the files and watch their directories" certbot_units
ok "units: plain files, copy them out of their directory" plain_units
ok "units: relative certificate paths, are made absolute" relative_units
ok "units: unrelated directories, never get a host mount" split_dirs
ok "units: the reload is forced" forced_reload
ok "units: enabled with systemctl" enabled_units
ok "units: leaving files mode, removes them" leaving_files
ok "units: re-running clears a leftover certificate directory" upgrading_clears_cert_dir

# ------------------------------------------------------------------------- re-runs
first_internet() {
  install --yes --site-name Test --access internet --domain a.example --tls auto
}

rerun_defaults() {
  new_case rerun-defaults
  first_internet || return 1
  printf '\n\n\n\n\n\n\n\n\n\n' > "$c/tty"
  out=$(install 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'Domain name [a.example]:'
}

rerun_backup() {
  new_case rerun-backup
  first_internet || return 1
  : > "$c/log"
  install --yes 2>> "$c/log" || return 1
  backup=$(grep -n 'Back up the database' "$c/log" | head -n 1 | cut -d: -f1)
  up=$(grep -n ' up -d ' "$c/log" | head -n 1 | cut -d: -f1)
  [ -n "$backup" ] && [ -n "$up" ] && [ "$backup" -lt "$up" ]
}

rerun_proxy_removes_caddy() {
  new_case rerun-proxy
  quiet || return 1
  : > "$c/calls"
  install --yes --site-name Test --access lan --tls proxy --proxy-address 10.0.0.2 &&
    grep -q 'rm -sf caddy' "$c/calls"
}

rerun_proxy_leaves_caddy() {
  new_case rerun-proxy-reload
  proxied() { install --yes --site-name Test --access lan --tls proxy --proxy-address 10.0.0.2; }
  proxied && : > "$c/calls" && proxied && ! grep -q 'caddy reload' "$c/calls"
}

rerun_stops_at_backup() {
  new_case rerun-stop
  quiet || return 1
  echo 'the old version' > "$c/opt/yato/compose.prod.yaml"
  : > "$c/calls"
  # The terminal ends without an Enter. Only the backup question reads it.
  if on_terminal '' --site-name New --access lan --lan-address 192.168.10.5 --domain 192.168.10.5 \
    --tls internal; then return 1; fi
  [ "$(cat "$c/opt/yato/compose.prod.yaml")" = 'the old version' ] &&
    grep -qx 'SITE_NAME="Test"' "$c/opt/yato/.env.production" &&
    ! grep -q ' up -d ' "$c/calls"
}

rerun_backup_command() {
  new_case rerun-backup-command
  quiet || return 1
  out=$(quiet 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF "sudo docker compose -f $c/opt/yato/compose.prod.yaml \
--env-file $c/opt/yato/.env.production exec -T postgres pg_dump"
}

rerun_backup_private() {
  new_case rerun-backup-private
  quiet || return 1
  cmd=$(quiet 2>&1 | grep pg_dump) || return 1
  (umask 022; cd "$c" && run_with "$c" /nonexistent sh -c "$cmd") && [ "$(stat -c %a "$c/yato.dump")" = 600 ]
}

eab_site() { # eab_site: an installed site whose certificate authority needs an EAB key
  (
    export YATO_EAB_HMAC=s3cret
    install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls auto \
      --acme-ca https://acme.test/directory --eab-kid kid1
  )
}
eab_kept() { grep -qx 'YATO_EAB_HMAC="s3cret"' "$c/opt/yato/.env.production"; }

rerun_eab_unattended() {
  new_case rerun-eab-yes
  eab_site && install --yes && eab_kept
}

rerun_eab_enter() {
  new_case rerun-eab-enter
  eab_site || return 1
  printf '\n' > "$c/tty"
  # Asked again and again, it would read that same empty line forever.
  run_with "$c" "$c/tty" timeout 15 sh "$tmp/install.sh" --dir "$c/opt" --bundle "$bundle" && eab_kept
}

rerun_eab_other_key() {
  new_case rerun-eab-other
  eab_site && install --yes --eab-kid kid2
}

start_fails() {
  new_case start-fails
  : > "$c/unhealthy"
  quiet
}

ok "rerun: earlier answers, are the defaults" rerun_defaults
ok "rerun: reminds to back up before upgrading" rerun_backup
ok "rerun: switching to proxy, removes the Caddy container" rerun_proxy_removes_caddy
ok "rerun: behind another proxy, does not reload a Caddy that is not there" rerun_proxy_leaves_caddy
ok "rerun: stopped at the backup question, changes nothing" rerun_stops_at_backup
ok "rerun: shows the command that backs up this directory's site" rerun_backup_command
ok "rerun: the backup it suggests, only its owner can read" rerun_backup_private
ok "rerun: --yes, keeps the stored EAB HMAC" rerun_eab_unattended
ok "rerun: Enter at the EAB HMAC prompt, keeps the stored one" rerun_eab_enter
refused "rerun: another EAB key ID, does not reuse the old HMAC" "set YATO_EAB_HMAC" rerun_eab_other_key
refused "start: a container is unhealthy, says how to read its log" "logs --tail" start_fails

# -------------------------------------------------------------------------- finish
finish_internal() {
  new_case finish-internal
  out=$(quiet 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'http://192.168.10.5/yato-ca.crt' &&
    printf '%s\n' "$out" | grep -qF 'Group Policy' &&
    printf '%s\n' "$out" | grep -qF 'macOS' &&
    printf '%s\n' "$out" | grep -qF 'Linux'
}

finish_owner_settings() {
  new_case finish-owner
  out=$(quiet 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'the first account becomes the site owner' &&
    printf '%s\n' "$out" | grep -qF "$c/opt/yato/.env.production"
}

finish_lab_check() {
  new_case finish-lab
  out=$(install --yes --site-name Test --access lan --domain judge.example.edu.tw --tls internal 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'nslookup judge.example.edu.tw'
}

finish_proxy_warning() {
  new_case finish-proxy
  out=$(install --yes --site-name Test --access lan --tls proxy --proxy-address 10.0.0.2 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF '3000' &&
    printf '%s\n' "$out" | grep -qF 'reachable from every network'
}

ok "finish: internal, explains the CA certificate" finish_internal
ok "finish: every mode, says who becomes the owner and where the settings are" finish_owner_settings
ok "finish: lan with a name, repeats the lab-machine check" finish_lab_check
ok "finish: proxy on another machine, warns the port is open" finish_proxy_warning

exit "$failed"
