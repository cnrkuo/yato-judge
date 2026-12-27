#!/bin/sh
# Installs YATO for real and uses it, the way people do. The release workflow runs
# this; so can a virtual machine. It changes the machine it runs on.
#
#   CI=1 sh docker/installer/test/real.sh typed <folder>
#       a new server where other programs have ports 3000 and 3001, everything
#       typed on a terminal
#   CI=1 sh docker/installer/test/real.sh upgrade <folder>
#       the newest published release, with an account and a problem, then this one
#
# <folder> is what `docker/release.sh bundle` wrote. The server has one address and
# its clock on UTC, as new servers do.
set -eu
cd "$(dirname "$0")/../../.."
[ -n "${CI:-}" ] || { echo 'This installs YATO on this very machine. If that is what you want, set CI=1.' >&2; exit 1; }

. docker/installer/test/terminal.sh
tmp=$(mktemp -d)
c=$tmp
around() { TERM=xterm SHELL=/bin/sh "$@"; }
limit=900 patience=4500 pause=0.2 # a download can take minutes
held= # the programs on ports 3000 and 3001
finished() { # with the screen, whatever happened
  status=$?
  # shellcheck disable=SC2086
  kill $held 2> /dev/null || true
  [ ! -s "$c/screen" ] || { echo; echo '--- the screen'; final_screen; }
  rm -rf "$tmp"
  exit "$status"
}
trap finished EXIT
trap 'exit 1' INT TERM HUP
well() { # well <what> <command…>
  what=$1; shift
  if "$@" > "$tmp/out" 2>&1; then echo "ok   $what"; else echo "FAIL $what"; cat "$tmp/out"; exit 1; fi
}

# ------------------------------------------------------------ the site, as a browser
site() { # site <path> [<curl option>…]: with the cookies, and trusting the site's own authority
  path=$1; shift
  curl -fsS --max-time 30 --cacert "$tmp/ca.crt" -b "$tmp/cookies" -c "$tmp/cookies" "$@" "https://$address$path"
}
send() { # send <path> <where it leads> <field=value>…: a form
  form=$1 there=$2; shift 2
  for field in "$@"; do shift; set -- "$@" --data-urlencode "$field"; done
  went=$(site "$form" -o "$tmp/answer" -w '%{redirect_url}' -H "Origin: https://$address" "$@") || return 1
  [ "$went" != "https://$address$there" ] || return 0
  # A form that is refused comes back, with the reason in it.
  echo "$form leads to '$went': $(tr '\n' ' ' < "$tmp/answer" | sed -n 's|.*role="alert"[^>]*>\([^<]*\)<.*|\1|p')"
  return 1
}
opens() {
  curl -fsSo "$tmp/ca.crt" "http://$address/yato-ca.crt" && site / > /dev/null
}
sign_in() { # sign_in <username> <password>: on a computer that hasn't been here before
  rm -f "$tmp/cookies"
  send /login / "identifier=$1" "password=$2" && site /settings | grep -qF "$1"
}
owners() { # the accounts and their levels
  sudo docker exec yato-postgres-1 psql -U yato -tAc 'select username, level from users order by id'
}
only_owner() { [ "$(owners)" = "$1|100" ]; } # only_owner <username>
all_well() ( # typed too: on a terminal, sudo runs its programs in another way
  c=$tmp/status limit=60
  mkdir "$c"
  if dialog 'yato status'; then returned=0; else returned=$?; fi
  final_screen
  return "$returned"
)

# ---------------------------------------------------------------------- the installs
hold_ports() { # the ones YATO likes
  mkdir "$tmp/nothing"
  for port in 3000 3001; do
    python3 -m http.server --bind 127.0.0.1 --directory "$tmp/nothing" "$port" > /dev/null 2>&1 &
    held="$held $!"
  done
  for port in 3000 3001; do
    curl -fsS --retry 20 --retry-delay 1 --retry-connrefused -o /dev/null "http://127.0.0.1:$port/" || return 1
  done
}
takes_others() { # and in its containers, the site and the API are where they always are
  for part in web api; do sudo docker port "yato-$part-1"; done > "$tmp/ports"
  cat "$tmp/ports"
  printf '%s\n' '3000/tcp -> 127.0.0.1:3002' '3001/tcp -> 127.0.0.1:3003' | diff - "$tmp/ports"
}
typed() {
  dialog "cat '$1/install.sh' | sh -s -- --bundle '$(ls "$1"/yato-v*.tar.gz)'" \
    'Site name [YATO Judge]: ' '電腦教室\n' \
    'Choose [1]: ' '\n' \
    'Time zone for contest times [Asia/Taipei]: ' '\n' \
    'Username: ' 'mrchen\n' \
    'E-mail: ' 'mrchen@school.edu\n' \
    'Password (hidden, at least 6 characters): ' 'correct horse\n' \
    'The same password again: ' 'correct horse\n' \
    'Press Enter to install' '\n'
}
says_ready() {
  showed '電腦教室 is ready.' 'Sign in as mrchen' && address=$(final_screen | sed -n 's|^  Address   https://||p') && [ -n "$address" ]
}
hides_password() { ! grep -qF 'correct horse' "$c/screen"; }

published() { # as it told people to, without a terminal
  curl -fsSLo "$tmp/published.sh" https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh &&
    sh "$tmp/published.sh" --yes --site-name Before --access lan --domain "$address" --tls internal
}
people_use_it() {
  # From Caddy itself: 0.4.1 doesn't give the file to a computer that doesn't trust it yet.
  sudo docker exec yato-caddy-1 cat /data/caddy/pki/authorities/local/root.crt > "$tmp/ca.crt" &&
    send /register / email=mrchen@school.edu username=mrchen 'password=correct horse' 'repeat=correct horse' &&
    send /problems /problems/1/edit 'title=Sum of two numbers'
}
one_enter() { # many people type `sudo sh`
  dialog "cat '$1/install.sh' | sudo sh -s -- --bundle '$(ls "$1"/yato-v*.tar.gz)'" 'Press Enter to upgrade' '\n'
}
backs_up() { # the shown command, in a terminal of the person who typed `sudo sh`
  shown=$(final_screen | sed -n 's/^ *\((umask .*)\)$/\1/p')
  (cd "$tmp" && sh -c "$shown") && [ "$(head -c 5 "$tmp/yato.dump")" = PGDMP ]
}
newer_now() { showed "Before is ready, now with YATO $version."; }
problem_there() { site /problems/1/edit | grep -qF 'Sum of two numbers'; }

folder=${2:?usage: real.sh typed|upgrade <folder>}
( . /etc/os-release; echo "on $PRETTY_NAME, $(sudo --version | head -n 1)" )
case $1 in
  typed)
    well 'typed: ports 3000 and 3001, are taken by other programs' hold_ports
    well 'typed: every answer, installs' typed "$folder"
    well 'typed: the site and the API, take the next free ports' takes_others
    well 'typed: the last screen, says ready with the address' says_ready
    well 'typed: the password, never shows' hides_password
    well 'typed: the address, opens with the file for lab computers' opens
    well 'typed: the owner, signs in' sign_in mrchen 'correct horse'
    well 'typed: that account, is the only one and owns the site' only_owner mrchen ;;
  upgrade)
    address=$(hostname -I | cut -d ' ' -f 1)
    version=$(basename "$folder"/yato-v*.tar.gz .tar.gz)
    version=${version#yato-v}
    well 'upgrade: the newest published release, installs' published
    well 'upgrade: an account and a problem, are made on it' people_use_it
    well 'upgrade: one Enter, installs this version' one_enter "$folder"
    well 'upgrade: the last screen, says ready with the new version' newer_now
    well 'upgrade: the backup command it showed, makes a backup' backs_up
    well 'upgrade: the same account, signs in' sign_in mrchen 'correct horse'
    well 'upgrade: the problem, is still there' problem_there ;;
  *) echo 'usage: real.sh typed|upgrade <folder>' >&2; exit 1 ;;
esac
well 'yato status: everything works, returns 0' all_well
cat "$tmp/out"
