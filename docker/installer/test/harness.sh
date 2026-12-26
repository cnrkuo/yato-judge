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
  case_name=$1; shift
  if "$@" > "$tmp/out" 2>&1; then pass "$case_name"; else fail "$case_name"; fi
}
exits() { # exits <name> <status> <command…>: exactly this status
  case_name=$1 case_status=$2 got=0; shift 2
  "$@" > "$tmp/out" 2>&1 || got=$?
  if [ "$got" = "$case_status" ]; then pass "$case_name"; else fail "$case_name (status $got)"; fi
}
# says <file> <message…>: every message is in it, whatever line breaks it got.
says() {
  tr -d '\r' < "$1" | tr -s '\n ' ' ' > "$tmp/one-line"; shift
  for wording in "$@"; do
    grep -qF -- "$wording" "$tmp/one-line" || { echo "missing: $wording"; return 1; }
  done
}
refused() { # refused <name> <message> <command…>: fails, and says why
  case_name=$1 case_message=$2; shift 2
  if ! "$@" > "$tmp/out" 2>&1 && says "$tmp/out" "$case_message" > /dev/null; then pass "$case_name"; else fail "$case_name"; fi
}
refused_and() { # refused_and <name> <message> <check> <command…>: fails, says why, and passes <check>
  case_name=$1 case_message=$2 case_check=$3; shift 3
  if ! "$@" > "$tmp/out" 2>&1 && says "$tmp/out" "$case_message" > /dev/null && "$case_check"; then pass "$case_name"; else fail "$case_name"; fi
}
refused_with() { # refused_with <name> <command> <message…>: fails, and names every message
  case_name=$1 case_command=$2; shift 2
  if "$case_command" > "$tmp/out" 2>&1; then fail "$case_name"; return; fi
  if says "$tmp/out" "$@" >> "$tmp/out"; then pass "$case_name"; else fail "$case_name"; fi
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

# A site that version 0.4 or later left in $c/opt, with its database.
installed_site() { # installed_site <version> [<settings line>…]
  site_of=$1; shift
  mkdir -p "$c/opt"
  tar -xzf "$bundle" -C "$c/opt"
  sed -i "s/YATO_TAG:-1.2.3/YATO_TAG:-$site_of/" "$c/opt/yato/compose.prod.yaml"
  sed 's/=secret$/=t/' docker/installer/test/settings/school-address.env > "$c/opt/yato/.env.production"
  for line in "$@"; do
    sed -i "/^${line%%=*}=/d" "$c/opt/yato/.env.production"
    printf '%s\n' "$line" >> "$c/opt/yato/.env.production"
  done
  echo yato_postgres >> "$c/volumes"
}

# /usr/bin without some commands, for servers that lack them.
without() { # without <command…>: prints a PATH
  few=$tmp/few/$(echo "$*" | tr ' ' -)
  mkdir -p "$few/bin" "$few/fake"
  ln -sf /usr/bin/* "$few/bin/" 2> /dev/null || true
  ln -sf "$fake"/* "$few/fake/"
  for missing in "$@"; do rm -f "${few:?}/bin/$missing" "${few:?}/fake/$missing"; done
  echo "$few/fake:$few/bin"
}

run_with() { # run_with <case dir> <terminal> <command…>: with the fake commands and that case's fixtures
  d=$1 tty=$2; shift 2
  env CALLS="$d/calls" CASE="$d" LOG="$d/log" \
    YATO_OS_RELEASE="$d/os-release" \
    YATO_SYSCTL_DIR="$d/sysctl" YATO_SYSTEMD_DIR="$d/systemd" \
    YATO_RELEASES="https://releases.test/download" \
    YATO_DOH="https://doh.test/dns-query" YATO_MYIP="https://ip.test" \
    YATO_LOG="$d/yato.log" YATO_MEMINFO="$d/meminfo" \
    YATO_DOCKER_DIR="$d/docker" YATO_DOCKER_CONFIG="$d/daemon.json" \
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
