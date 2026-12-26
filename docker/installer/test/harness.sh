# Shared by the tests in this folder: fake commands, fixtures and assertions.
# Names read "subject: scenario, result". The bundle under test is the real
# release bundle.
set -eu
cd "$(dirname "$0")/../../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
trap '' PIPE # an answer typed for a program that has just ended
failed=0
: > "$tmp/everything"

pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; cat "$tmp/out"; failed=1; }
ok() { # ok <name> <command…>: the command succeeds
  case_name=$1; shift
  if "$@" > "$tmp/out" 2>&1; then pass "$case_name"; else fail "$case_name"; fi
  cat "$tmp/out" >> "$tmp/everything"
}
exits() { # exits <name> <status> <command…>: exactly this status
  case_name=$1 case_status=$2 got=0; shift 2
  "$@" > "$tmp/out" 2>&1 || got=$?
  if [ "$got" = "$case_status" ]; then pass "$case_name"; else fail "$case_name (status $got)"; fi
}
colours="s/$(printf '\033')\[[0-9;]*[mK]//g"
# says <file> <message…>: every message is in it, whatever line breaks and colours it got.
says() {
  sed "$colours" "$1" | tr -d '\r' | tr -s '\n ' ' ' > "$tmp/one-line"; shift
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
  cat "$tmp/out" >> "$tmp/everything"
}

# The last test of every file that shows screens: no line on them was wider than
# 80 columns. Addresses and commands to copy may be, and what people type.
all_lines_fit() {
  cat "$tmp"/cases/*/screen "$tmp"/cases/*/said "$tmp/everything" 2> /dev/null | sed -e 's/\r$//' -e 's/.*\r//' \
    -e "$colours" -e "s|$tmp/cases/[^/]*|/srv|g" -e "s|$tmp|/srv|g" -e 's/✓/x/g' -e 's/✗/x/g' -e 's/…/x/g' |
    grep -vE '^ *https?://[^ ]*$|^  (\(umask|curl|wget|sudo|docker|sh) |^(missing|shown|didn|curl:|\{)|^    ' > "$tmp/lines"
  [ -s "$tmp/lines" ] || return 1
  cat "$tmp"/cases/*/typed 2> /dev/null | awk -v lines="$tmp/lines" '
    length($0) > 9 { typed[$0] }
    END {
      while ((getline line < lines) > 0) {
        if (length(line) <= 80) continue
        for (text in typed) {
          before = length(line) - length(text)
          if (before > 0 && before <= 80 && substr(line, before + 1) == text) line = ""
        }
        if (line != "") print line
      }
    }' | sort -u > "$tmp/wide"
  if [ -s "$tmp/wide" ]; then cat "$tmp/wide"; return 1; fi
}
done_testing() {
  ok "width: every line these tests printed, fits 80 columns" all_lines_fit
  exit "$failed"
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
  looks_in=
  c=$tmp/cases/$1
  rm -rf "$c"
  mkdir -p "$c/doh" "$c/sysctl" "$c/systemd" "$c/bin"
  : > "$c/screen"
  echo 'MemTotal:        8131012 kB' > "$c/meminfo"
  : > "$c/calls"
  os_release "$c" ubuntu 24.04 noble
  mkdir -p "$c/zoneinfo/Asia" "$c/zoneinfo/Etc" "$c/zoneinfo/posix/Asia"
  for zone in UTC Etc/UTC Asia/Taipei Asia/Tokyo posix/Asia/Taipei; do printf 'TZif2' > "$c/zoneinfo/$zone"; done
  echo '# version 2026a' > "$c/zoneinfo/tzdata.zi"
  clock_on Asia/Taipei
}
clock_on() { ln -sfn "$c/zoneinfo/$1" "$c/localtime"; } # clock_on <time zone>

caa_fixture() { # caa_fixture <case> <name> <quoted JSON data>
  mkdir -p "$1/doh"
  printf '{"Status":0,"Answer":[{"name":"%s.","type":257,"TTL":300,"data":%s}]}\n' "$2" "$3" > "$1/doh/$2.CAA.json"
}

# Certificates and keys: judge.school.edu (judge, wild), for others (other,
# address) and one that has expired (old).
certificates_in() { # certificates_in <dir>
  pair() { # pair <name> <subjectAltName>
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj "/CN=$1" \
      -addext "subjectAltName=$2" -days 30 -keyout "$certs/$1.key" -out "$certs/$1.crt" 2> /dev/null
  }
  signed() {
    openssl x509 -req -in "$certs/old.csr" -signkey "$certs/old.key" -extfile "$certs/old.ext" \
      -out "$certs/old.crt" "$@" 2> /dev/null
  }
  certs=$1
  pair judge DNS:judge.school.edu,DNS:www.school.edu
  pair wild 'DNS:*.school.edu'
  pair other DNS:mail.school.edu,DNS:school.edu
  pair address IP:192.168.10.5
  echo 'subjectAltName=DNS:judge.school.edu' > "$certs/old.ext"
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj /CN=old \
    -keyout "$certs/old.key" -out "$certs/old.csr" 2> /dev/null
  # OpenSSL 3.4 takes the dates, older ones a negative number of days.
  signed -not_before 20250101000000Z -not_after 20250203000000Z || signed -days -1
}

# Everything of an installed site runs, and people have been using it.
running_site() { # running_site <version> [<settings line>…]
  installed_site "$@"
  printf '%s\n' 'postgres - x' 'rabbitmq - x' 'api 3001 x' 'web 3000 x' 'judge - x' 'caddy 443 x' > "$c/containers"
}

# A site that version 0.4 or later left in $c/opt, with its database and an account.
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
  echo mrchen > "$c/accounts"
  printf '%s\n' 'postgres - x' 'api 3001 x' > "$c/containers"
}

# /usr/bin without some commands, for servers that lack them: looks_in=$(without curl)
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
    YATO_SYSCTL_DIR="$d/sysctl" YATO_SYSTEMD_DIR="$d/systemd" YATO_APT_DIR="$d/apt" YATO_BIN="$d/bin" \
    YATO_RELEASES="https://releases.test/download" \
    YATO_DOH="https://doh.test/dns-query" YATO_MYIP="https://ip.test" \
    YATO_LOG="$d/yato.log" YATO_MEMINFO="$d/meminfo" \
    YATO_DOCKER_DIR="$d/docker" YATO_DOCKER_CONFIG="$d/daemon.json" \
    YATO_LOCALTIME="$d/localtime" YATO_ZONEINFO="$d/zoneinfo" \
    YATO_TTY="$tty" LC_ALL=C.UTF-8 TERM=xterm SHELL=/bin/sh PATH="${looks_in:-$fake:/usr/bin:/bin}" BUNDLE="$bundle" \
    "$@"
}

run_at() { # run_at <case dir> <installer arguments…>
  d=$1; shift
  [ -f "$d/tty" ] && tty=$d/tty || tty=/nonexistent
  run_with "$d" "$tty" sh "$installer" "$@"
}

install() { run_at "$c" --dir "$c/opt" --bundle "$bundle" "$@"; }
quiet() { install --yes --site-name Test --access lan --tls internal "$@"; }
fresh() { quiet > "$c/said" 2>&1 || { cat "$c/said"; return 1; }; }
upgraded() { install --yes > "$c/said" 2>&1 || { cat "$c/said"; return 1; }; }
said() { says "$c/said" "$@"; } # said <message…>: such a run printed every message
unsaid() { if says "$c/said" "$@" > /dev/null; then echo "shown: $*"; return 1; fi; }
settings() { sed -n "s/^$1=//p" "$c/opt/yato/.env.production" | tr -d '"'; } # settings <key>
did() { # did <command…>: these commands ran, in this order
  after_line=0
  for wanted in "$@"; do
    found_line=$(tail -n "+$((after_line + 1))" "$c/calls" | grep -nF -m 1 -- "$wanted" | cut -d : -f 1)
    [ -n "$found_line" ] || { echo "didn't run, or too early: $wanted"; grep -v '^sudo\|^ip \|^docker ps' "$c/calls"; return 1; }
    after_line=$((after_line + found_line))
  done
}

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
# Enter, \003 is Ctrl-C, empty only waits for the text, and HANG-UP takes the
# terminal away once a download hangs. What was on the screen stays in $c/screen.
# It fails when a question never shows, whatever the command returns.
dialog() {
  command=$1; shift
  rm -f "$c/keys"
  mkfifo "$c/keys"
  : > "$c/screen"
  # A command in the background starts with Ctrl-C ignored, and a shell can't undo that.
  run_with "$c" /dev/tty env --default-signal=INT,PIPE timeout 30 script -qefc "$command" /dev/null < "$c/keys" > "$c/screen" 2>&1 &
  dialog_pid=$!
  exec 9> "$c/keys"
  seen=0 missed=
  while [ $# -gt 0 ]; do
    tries=0
    until found_at=$(tail -c "+$((seen + 1))" "$c/screen" | grep -aobF -m 1 -- "$1" | head -n 1 | cut -d : -f 1); [ -n "$found_at" ]; do
      kill -0 "$dialog_pid" 2> /dev/null || { echo "ended before: $1"; missed=1; break 2; }
      tries=$((tries + 1))
      [ "$tries" -lt 500 ] || { echo "never showed: $1"; missed=1; kill "$dialog_pid"; break 2; }
      sleep 0.02
    done
    seen=$((seen + found_at + $(printf '%s' "$1" | wc -c)))
    # shellcheck disable=SC2059
    case $2 in
      HANG-UP) soon test -e "$c/hanging" && pkill -9 -f -- "^script -qefc .*$c" ;;
      *) printf "$2" >&9 || true; printf "$2" | tr -d '\003' >> "$c/typed" ;;
    esac
    shift 2
  done
  if wait "$dialog_pid" 2> /dev/null; then status=0; else status=$?; fi
  exec 9>&-
  [ -z "$missed" ] || return 1
  return "$status"
}

showed() { says "$c/screen" "$@"; } # showed <message…>: every message was on the screen

# part <name>: reads a script on standard input that uses the installer's
# functions, and leaves it in $c/<name>.sh.
part() {
  { echo ". $tmp/lib.sh"; cat; } > "$c/$1.sh"
}
part_plain() { run_with "$c" /nonexistent sh "$c/$1.sh"; } # without a terminal
# The screen after the last line was redrawn: no carriage returns, no colours.
final_screen() { sed -e 's/\r$//' -e 's/.*\r//' -e "$colours" "$c/screen"; }

# look "<flags>" [<question> <typed>]…: everything up to Enter on the review
# screen, on a terminal. The answers are in $c/answers when it went on.
look() {
  part look <<'PART'
prepare "$@"
for name in site_name access domain lan_addr public_addr tls_mode acme_ca cert key proxy_address time_zone \
  owner_username owner_email; do
  eval "printf '%s=%s\n' $name \"\$$name\""
done > "$CASE/answers"
PART
  flags=$1; shift
  rm -f "$c/answers"
  dialog "sh $c/look.sh --dir $c/opt --bundle $bundle $flags" "$@"
}
# The last screen of an unattended run, from the last step on, with its time as 0 s.
last_of() { sed -n -e '/^  [^ ]* Site.* judge work/,$p' -e '/^  ! Only the /,$p' "$1" | sed '1s/[0-9]* s$/0 s/'; } # last_of <file>
answered() { # answered <name=value…>: with exactly these answers
  for line in "$@"; do
    grep -qxF -- "$line" "$c/answers" || { echo "missing: $line"; cat "$c/answers"; return 1; }
  done
}
hid() { if says "$c/screen" "$@" > /dev/null; then echo "shown: $*"; return 1; fi; }
from() { final_screen | sed 's/ $//' | sed -n "/$1/,\$p"; } # from <text>: the screen from there on
install_key='Press Enter to install, or type a number to change a line:'
upgrade_key='Press Enter to upgrade, or type a number to change a line:'
apply_key='Press Enter to apply these settings, or type a number to change a line:'
start_key='Press Enter to start it, or type a number to change a line:'

public_dns() { # public_dns <name> <type> <address…>: what it says from now on
  number=1
  [ "$2" = A ] || number=28
  { printf '{"Status":0,"Answer":['
    comma=
    for address in "$@"; do
      case $address in "$1"|"$2") continue ;; esac
      printf '%s{"name":"%s.","type":%s,"TTL":300,"data":"%s"}' "$comma" "$1" "$number" "$address"
      comma=,
    done
    printf ']}\n'; } > "$c/doh/$1.$2.json"
}
