# Shared by the tests in this folder: fake commands, fixtures and assertions.
# Names read "subject: scenario, result". Fake commands on PATH record their
# arguments in $CALLS; the bundle under test is the real release bundle.
set -eu
cd "$(dirname "$0")/../../.."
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
installer=$tmp/dist/install.sh
# The functions alone: everything but the last line, which runs them.
sed '$d' "$installer" > "$tmp/lib.sh"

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

caa_fixture() { # caa_fixture <case> <name> <quoted JSON data>
  mkdir -p "$1/doh"
  printf '{"Status":0,"Answer":[{"name":"%s.","type":257,"TTL":300,"data":%s}]}\n' "$2" "$3" > "$1/doh/$2.CAA.json"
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
  run_with "$d" "$tty" sh "$installer" "$@"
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
    script -qec "cat $installer | sh -s -- --dir $c/opt --bundle $bundle $*" /dev/null
}
without_terminal() { # without_terminal <installer arguments…>
  run_with "$c" /dev/tty setsid -w timeout 15 sh "$installer" --dir "$c/opt" --bundle "$bundle" "$@"
}
