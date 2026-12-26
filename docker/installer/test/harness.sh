# Shared by the tests in this folder: fake commands, fixtures and assertions.
# Names read "subject: scenario, result". The bundle under test is the real
# release bundle.
set -eu
cd "$(dirname "$0")/../../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
trap '' PIPE # an answer typed for a program that has just ended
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
# says <file> <message…>: every message is in it, whatever line breaks it got.
says() {
  tr -d '\r' < "$1" | tr -s '\n ' ' ' > "$tmp/one-line"; shift
  for message in "$@"; do
    grep -qF -- "$message" "$tmp/one-line" || { echo "missing: $message"; return 1; }
  done
}
refused() { # refused <name> <message> <command…>: fails, and says why
  name=$1 message=$2; shift 2
  if ! "$@" > "$tmp/out" 2>&1 && says "$tmp/out" "$message" > /dev/null; then pass "$name"; else fail "$name"; fi
}
refused_and() { # refused_and <name> <message> <check> <command…>: fails, says why, and passes <check>
  name=$1 message=$2 check=$3; shift 3
  if ! "$@" > "$tmp/out" 2>&1 && says "$tmp/out" "$message" > /dev/null && "$check"; then pass "$name"; else fail "$name"; fi
}
refused_with() { # refused_with <name> <command> <message…>: fails, and names every message
  name=$1 cmd=$2; shift 2
  if "$cmd" > "$tmp/out" 2>&1; then fail "$name"; return; fi
  if says "$tmp/out" "$@" >> "$tmp/out"; then pass "$name"; else fail "$name"; fi
}

# ---------------------------------------------------------- the script and bundle
bundle=$tmp/dist/yato-v1.2.3.tar.gz
sh docker/release.sh bundle 1.2.3 "$tmp/dist" > /dev/null
installer=$tmp/dist/install.sh
# The functions alone: everything but the last line, which runs them.
sed '$d' "$installer" > "$tmp/lib.sh"

# The fake commands are in fake/. They come first on PATH, remember things in
# the case's folder ($CASE) and write what they were asked to $CALLS.
fake=$PWD/docker/installer/test/fake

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
  : > "$c/screen"
  echo 'MemTotal:        8131012 kB' > "$c/meminfo"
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
    YATO_LOG="$d/yato.log" YATO_MEMINFO="$d/meminfo" \
    YATO_TTY="$tty" LC_ALL=C.UTF-8 TERM=xterm SHELL=/bin/sh PATH="$fake:/usr/bin:/bin" BUNDLE="$bundle" \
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

# soon <command…>: it succeeds within five seconds.
soon() {
  tries=0
  until "$@"; do
    tries=$((tries + 1))
    [ "$tries" -lt 250 ] || { echo "not within five seconds: $*"; return 1; }
    sleep 0.02
  done
}

# dialog <command> [<question> <typed>]…: runs COMMAND on a real terminal and
# types each answer once its question shows. TYPED is a printf format: \n is
# Enter, \003 is Ctrl-C. What was on the screen stays in $c/screen.
dialog() {
  command=$1; shift
  rm -f "$c/keys"
  mkfifo "$c/keys"
  : > "$c/screen"
  # A command in the background starts with Ctrl-C ignored, and a shell can't undo that.
  run_with "$c" /dev/tty env --default-signal=INT,PIPE timeout 20 script -qefc "$command" /dev/null < "$c/keys" > "$c/screen" 2>&1 &
  dialog_pid=$!
  exec 9> "$c/keys"
  seen=0
  while [ $# -gt 0 ]; do
    until tail -c "+$((seen + 1))" "$c/screen" | grep -qF -- "$1"; do
      kill -0 "$dialog_pid" 2> /dev/null || { echo "ended before: $1"; break 2; }
      sleep 0.02
    done
    seen=$(wc -c < "$c/screen")
    # shellcheck disable=SC2059
    printf "$2" >&9 || true
    shift 2
  done
  if wait "$dialog_pid"; then status=0; else status=$?; fi
  exec 9>&-
  return "$status"
}

# part <name>: reads a script on standard input that uses the installer's
# functions, and leaves it in $c/<name>.sh.
part() {
  { echo ". $tmp/lib.sh"; cat; } > "$c/$1.sh"
}
part_plain() { run_with "$c" /nonexistent sh "$c/$1.sh"; } # without a terminal
# The screen after the last line was redrawn: no carriage returns, no colours.
final_screen() { sed -e 's/\r$//' -e 's/.*\r//' -e "s/$(printf '\033')\[[0-9;]*[mK]//g" "$c/screen"; }
