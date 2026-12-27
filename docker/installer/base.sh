#!/bin/sh
# Installs YATO Judge. The same file stays on the server as the `yato` command.
#
#   curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
#   wget -qO- https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
#
# It checks the server, asks a few questions and shows the answers on one
# screen; nothing changes before Enter is pressed there. Run it again to
# upgrade or to change an answer. Its source is docker/installer/.
set -eu

# release.sh replaces this line's version when it publishes install.sh.
version=@VERSION@

# Test hooks; every one has the production default.
YATO_OS_RELEASE=${YATO_OS_RELEASE:-/etc/os-release}
YATO_SYSCTL_DIR=${YATO_SYSCTL_DIR:-/etc/sysctl.d}
YATO_SYSTEMD_DIR=${YATO_SYSTEMD_DIR:-/etc/systemd/system}
YATO_APT_DIR=${YATO_APT_DIR:-/etc/apt}
YATO_BIN=${YATO_BIN:-/usr/local/bin}
YATO_LOG=${YATO_LOG:-/var/log/yato.log}
YATO_RELEASES=${YATO_RELEASES:-https://github.com/cnrkuo/yato-judge/releases/download}
YATO_DOH=${YATO_DOH:-https://cloudflare-dns.com/dns-query}
YATO_MYIP=${YATO_MYIP:-https://api.ipify.org}
YATO_TTY=${YATO_TTY:-/dev/tty}
YATO_MEMINFO=${YATO_MEMINFO:-/proc/meminfo}
YATO_LOCALTIME=${YATO_LOCALTIME:-/etc/localtime}
YATO_ZONEINFO=${YATO_ZONEINFO:-/usr/share/zoneinfo}
YATO_DOCKER_DIR=${YATO_DOCKER_DIR:-/var/lib/docker}
YATO_DOCKER_CONFIG=${YATO_DOCKER_CONFIG:-/etc/docker/daemon.json}

project=${COMPOSE_PROJECT_NAME:-yato}
registry=ghcr.io/cnrkuo/yato-judge
github=https://github.com/cnrkuo/yato-judge

# No other program gets these two in its environment, and Compose would take them
# from there before the settings file. One that comes from a file can end in line
# breaks, which this leaves out.
given_password=$(printf '%s' "${YATO_OWNER_PASSWORD:-}")
given_hmac=$(printf '%s' "${YATO_EAB_HMAC:-}")
unset YATO_OWNER_PASSWORD YATO_EAB_HMAC

# Defaults; parse_flags and become_admin overwrite them.
sudo=
no_sudo=
as_root= # in front of a command that people type themselves
install_dir=/opt/yato
env_file=
bundle=
bundle_file=
yes=
f_site_name=
f_access=
f_domain=
f_public_address=
f_lan_address=
f_tls=
f_acme_ca=
f_eab_kid=
f_cert=
f_key=
f_proxy_address=
f_timezone=
f_owner_username=
f_owner_email=
os_id=
version_id=
codename=

# The answers.
site_name=
access=
domain=
public_addr=
lan_addr=
tls_mode=
acme_ca=
eab_kid=
eab_hmac=
cert=
key=
proxy_address=
time_zone=
owner_username=
owner_email=
owner_password=

# What an installed site has now.
saved_name=
saved_address=
saved_https=

# asking: nothing has changed yet. installing: after Enter. command: `yato …`.
stage=asking
explained=
interactive=
introduced=
hidden=
troubles=
heading=
looked_up=
own_dns_only=
work=
ticker=
keeper=
log_open=
step_name=
doing=install # or upgrade, "start it", "apply these settings"
owner_made=
first_account=
overtaken=
problem=
refusal=
asked_at=

# ------------------------------------------------------------------- the screen
say() { printf '%s\n' "$*"; }

# The words carry the meaning, colour only repeats it.
set_look() {
  good='✓' bad='✗' live=
  case ${LC_ALL:-${LC_CTYPE:-${LANG:-}}} in
    *[Uu][Tt][Ff]8*|*[Uu][Tt][Ff]-8*) ;;
    *) good=+ bad=x ;;
  esac
  # The console of a server without a desktop is UTF-8 but can't draw them.
  if [ "${TERM:-}" = linux ]; then good=+ bad=x; fi
  green= yellow= red= plain=
  [ -t 1 ] && [ "${TERM:-dumb}" != dumb ] || return 0
  live=1
  # Ubuntu 26.04's stty also sets the terminal, which stops it in the background.
  columns=$(trap '' TTOU; stty size < "$YATO_TTY" 2> /dev/null | cut -d ' ' -f 2)
  [ "${columns:-0}" -gt 0 ] || columns=80
  [ -z "${NO_COLOR:-}" ] || return 0
  _esc=$(printf '\033')
  green="$_esc[32m" yellow="$_esc[33m" red="$_esc[31m" plain="$_esc[0m"
}

# wrap <first> <rest> <text>: TEXT in lines of at most 80 columns, the first
# behind FIRST and the others behind REST, which looks as wide. A command in
# `backticks` stays on one line. Counts bytes: never less than the columns.
wrap() {
  FIRST=$1 REST=$2 TEXT=$3 LC_ALL=C awk '
    BEGIN {
      n = split(ENVIRON["TEXT"], part, "`")
      for (i = 1; i <= n; i++) {
        if (i % 2 == 0) gsub(/ /, "\001", part[i])
        text = text (i > 1 ? "`" : "") part[i]
      }
      n = split(text, word, " ")
      room = 80 - length(ENVIRON["REST"])
      lead = ENVIRON["FIRST"]
      for (i = 1; i <= n; i++) {
        if (line != "" && length(line) + 1 + length(word[i]) > room) {
          gsub(/\001/, " ", line)
          print lead line
          lead = ENVIRON["REST"]
          line = word[i]
        } else line = line (line == "" ? "" : " ") word[i]
      }
      gsub(/\001/, " ", line)
      print lead line
    }'
}

sign() { # sign ok|note|warn|bad: in $_sign
  case $1 in
    ok) _sign=$green$good$plain ;;
    note) _sign=- ;;
    warn) _sign=$yellow!$plain ;;
    bad) _sign=$red$bad$plain ;;
  esac
}

mark() { # mark ok|note|warn|bad <text>: one line of a list
  sign "$1"
  wrap "  $_sign " '    ' "$2"
}

# What takes a moment is named on the screen until it is over.
waiting() { # waiting <what is going on>
  if [ -z "$live" ] || [ -n "$ticker" ]; then return 0; fi
  printf '\r%.*s\033[K' "$((columns - 1))" "  - $1" >&5
}
waited() { if [ -n "$live" ] && [ -z "$ticker" ]; then printf '\r\033[K' >&5; fi; }

shell_word() { # shell_word <path>: the way it goes into a command to paste
  case $1 in
    *[!A-Za-z0-9_./-]*) printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")" ;;
    *) printf '%s' "$1" ;;
  esac
}

# installer_line [<YATO's folder>]: the command that runs the installer, to paste.
# sh would take a bare --dir for a flag of its own.
installer_line() {
  _dir=${1:-$install_dir}
  printf '%s' "curl -fsSL $github/releases/latest/download/install.sh | sh"
  if [ "$_dir" != /opt/yato ]; then printf ' -s -- --dir %s' "$(shell_word "$_dir")"; fi
}

# die <what is wrong> [<more>]…: ends the installer. Each argument is a paragraph.
die() {
  stop_ticking
  {
    mark bad "$1"
    shift
    for _more in "$@"; do wrap '    ' '    ' "$_more"; done
    if [ "$stage" = asking ]; then say 'Nothing has changed on this server.'; fi
  } >&2
  give_up
}

duration() { # duration <seconds>: "40 s", "3 min 38 s"
  if [ "$1" -lt 60 ]; then
    printf '%s s' "$1"
  else
    printf '%s min %s s' $(($1 / 60)) $(($1 % 60))
  fi
}

# ----------------------------------------------------------------- the terminal
# Whether someone can answer. /dev/tty looks readable even when there is no
# terminal; only opening it tells.
has_terminal() { ( : < "$YATO_TTY" ) 2> /dev/null; }

open_terminal() { # answers come from descriptor 3: standard input is the script
  if [ -n "$yes" ] || ! has_terminal; then return 0; fi
  come_forward
  exec 3< "$YATO_TTY"
  interactive=1
}

# In `curl … | sudo sh`, sudo starts this shell in the background of the terminal
# and brings it forward once the terminal has stopped it. The sudo of Ubuntu
# 26.04 then wakes the shell only, and none of the programs it is waiting for.
# So it stops here, by itself.
come_forward() {
  read -r _ _ _ _ _group _ _ _front _ < "/proc/$$/stat" || return 0
  if [ "$_front" -gt 0 ] && [ "$_group" != "$_front" ]; then kill -TTIN 0; fi
}

# The programs we start get no input. One of them would take what people type
# for the next command, and with that sudo it would wait forever.
no_input() { exec < /dev/null; }

# What was typed before its question showed was meant for nothing on the screen.
forget_typing() {
  [ -t 3 ] || return 0
  dd if="$YATO_TTY" of=/dev/null iflag=nonblock bs=4096 count=64 2> /dev/null || true
}

read_line() { # what is typed next, in $line, without the spaces around it
  IFS= read -r line <&3 || interrupted
  line=$(printf '%s' "$line" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
}

# ------------------------------------------------------------------ start and end
start_up() {
  umask 022 # with a stricter one, only root could run `yato`; secrets get their own mode
  set_look
  # From here on other programs speak English: some of what they say is read.
  LC_ALL=C.UTF-8
  export LC_ALL
  unset LANGUAGE
  exec 5>&1 # the screen, for a step whose output goes to the log
  trap clean_up EXIT
  trap interrupted INT TERM HUP
  { work=$(mktemp -d) && echo > "$work/settings" && : > "$work/settings"; } 2> /dev/null ||
    die "Nothing can be written to ${TMPDIR:-/tmp}. The disk may be full, which \`df -h\` tells."
}

show_typing() {
  [ -n "$hidden" ] || return 0
  hidden=
  stty echo <&3 2> /dev/null || true
}

clean_up() {
  _ended=$?
  stop_ticking
  show_typing
  [ "$_ended" = 0 ] || [ -n "$explained" ] || [ "$stage" = command ] || own_error
  if [ -n "$keeper" ]; then kill "$keeper" 2> /dev/null || true; fi
  if [ -n "$log_open" ]; then $sudo chown 0:0 "$YATO_LOG" 2> /dev/null || true; fi
  if [ -n "$work" ]; then rm -rf "$work"; fi
}

# Every end that says why goes through here. clean_up speaks up for any other:
# a command that failed where none should.
give_up() { # give_up [<exit status>]
  explained=1
  exit "${1:-1}"
}

own_error() {
  {
    mark bad 'The installer stopped because of an error in the installer itself.'
    if [ "$stage" = asking ]; then say 'Nothing has changed on this server.'; fi
    say 'Run the same command again. If it stops here again, report what it printed:'
    say "$github/issues"
  } >&2
}

interrupted() { # Ctrl-C, or the terminal is gone
  trap '' INT TERM HUP
  stop_ticking
  case $stage in
    asking) printf '\nStopped. Nothing has changed on this server.\n' ;;
    installing)
      _while=
      [ -z "$step_name" ] || _while=" while $(printf '%s' "$step_name" | sed 's/^./\L&/')"
      printf '\n'
      wrap '' '' "Stopped$_while. Run the same command again to continue."
      ;;
  esac >&2
  give_up 130
}

# Asks for the password once, before anything else, and keeps it valid: a
# download can take longer than sudo remembers.
become_admin() {
  if [ "$(id -u)" = 0 ]; then
    as_root=${SUDO_USER:+sudo } # `sudo sh`: their other terminals aren't root
    return 0
  fi
  if [ "$stage" = command ]; then _this=This; else _this=Installing; fi
  if ! command -v sudo > /dev/null 2>&1; then no_sudo=1; return 0; fi
  if ! sudo -n true 2> /dev/null; then
    has_terminal || die "$_this needs administrator rights, and nobody is here to type a password. Run it as root."
    say "$_this needs administrator rights. Enter the password you log in with."
    sudo -v || die "sudo didn't give administrator rights." \
      'If the password was wrong, run the same command again. If this account may not use sudo, log in with one that may, or become root with `su -`.'
    say ''
  fi
  sudo=sudo as_root='sudo '
  project=yato # sudo keeps COMPOSE_PROJECT_NAME from Compose
  unset COMPOSE_PROJECT_NAME
  # Nothing of the installer's stays open in it: whoever waits for the end of
  # the installer's output would wait for its last sleep too.
  while kill -0 "$$" 2> /dev/null && sudo -n -v; do sleep 50; done < /dev/null > /dev/null 2>&1 3<&- 5>&- &
  keeper=$!
}

# -------------------------------------------------------------- the log and steps
# What other programs print goes to the log, which is written through one open
# descriptor. Holding it locked keeps a second installer out.
open_log() {
  $sudo touch "$YATO_LOG"
  $sudo chmod 600 "$YATO_LOG"
  $sudo chown "$(id -u)" "$YATO_LOG"
  exec 4>> "$YATO_LOG"
  # After a Ctrl-C, a program that sudo started may need a moment more to end.
  if ! flock -n 4; then
    mark note 'Waiting for an earlier run of the installer to end'
    flock -w 60 4 || die 'The installer is already running on this server. Wait until it is done.'
  fi
  log_open=1
  printf '\n=== %s, YATO %s\n' "$(date)" "$version" >&4
}

# attempt <command…>: runs it with its output in the log, up to its first
# failing command, and leaves the result in $status.
attempt() {
  set +e
  ( set -e; "$@" ) < /dev/null >&4 2>&4 3<&-
  status=$?
  set -e
  # sudo gives its command a terminal of its own, so a Ctrl-C can reach only
  # the command.
  if [ "$status" = 130 ]; then interrupted; fi
}

run() { # run <command…>: like attempt, but a failure ends the installer
  attempt "$@"
  [ "$status" = 0 ] || step_failed
}

# A step is one line on the screen. While it runs, the line shows how long it
# has taken already.
step() { # step <running text> <text if it fails>
  stop_ticking
  step_name=$1 step_trouble=$2
  step_start=$(date +%s)
  step_from=$(($(wc -l < "$YATO_LOG") + 1))
  printf '%s' "$1" > "$work/running"
  : > "$work/detail"
  if [ -n "$live" ]; then
    keep_ticking 4>&- &
    ticker=$!
  else
    mark note "$1"
  fi
}

keep_ticking() {
  while :; do
    _detail=$(cat "$work/detail")
    _line=$(printf '  - %-40s%s' "$(cat "$work/running")" "${_detail:+$_detail, }$(duration $(($(date +%s) - step_start)))")
    printf '\r%.*s\033[K' "$((columns - 1))" "$_line"
    sleep 1 > /dev/null 2>&1 5>&-
  done
}

stop_ticking() {
  [ -n "$ticker" ] || return 0
  kill "$ticker" 2> /dev/null || true
  wait "$ticker" 2> /dev/null || true
  ticker=
  printf '\r\033[K' >&5
}

detail() { printf '%s' "$1" > "$work/detail"; } # behind the running text

now_doing() { # now_doing <text>: other words on the step's line, also from inside the step
  printf '%s' "$1" > "$work/running"
  if [ -z "$live" ]; then mark note "$1" >&5; fi
}

step_done() { # step_done <finished text> [<sign>]
  stop_ticking
  sign "${2:-ok}"
  printf '  %s %-38s  %s\n' "$_sign" "$1" "$(duration $(($(date +%s) - step_start)))"
  step_name=
}

step_failed() { # step_failed [<why>]: ends the installer. Without a reason, the log tells it.
  stop_ticking
  {
    mark bad "$step_trouble"
    if [ $# -gt 0 ]; then say ''; wrap '' '' "$1"; else explain_failure; fi
  } >&2
  give_up
}

explain_failure() {
  _said=$(tail -n "+$step_from" "$YATO_LOG")
  say ''
  if known_cause "$_said"; then
    wrap '' '' "$why"
    [ -z "$page" ] || say "$github/blob/v$version/docs/$page"
    return 0
  fi
  say 'The last lines of what happened:'
  printf '%s\n' "$_said" | tail -n 10 | cut -c 1-76 | sed 's/^/    /'
  say ''
  wrap '' '' "\`${as_root}cat $YATO_LOG\` shows all of it. Run the same command again to continue. If it stops here again, report these lines:"
  say "$github/issues"
}
