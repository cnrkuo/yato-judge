# Types answers on a real terminal, and reads what was on the screen. For the
# tests with fake commands (harness.sh) and the real installs (real.sh). $tmp is
# a folder of the test's own, and $c the one for the case at hand.

colours="s/$(printf '\033')\[[0-9;]*[mK]//g"
# says <file> <message…>: every message is in it, whatever line breaks and colours it got.
says() {
  sed "$colours" "$1" | tr -d '\r' | tr -s '\n ' ' ' > "$tmp/one-line"; shift
  for wording in "$@"; do
    grep -qF -- "$wording" "$tmp/one-line" || { echo "missing: $wording"; return 1; }
  done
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
# Enter, \003 is Ctrl-C, empty only waits for the text, HANG-UP takes the
# terminal away once a download hangs, and "do <command>" is what happens
# elsewhere meanwhile. What was on the screen stays in $c/screen.
# It fails when a question never shows, whatever the command returns. The one who
# sources this file says with around() what the command runs with.
dialog() {
  command=$1; shift
  rm -f "$c/keys"
  mkfifo "$c/keys"
  : > "$c/screen"
  # A command in the background starts with Ctrl-C ignored, and a shell can't undo
  # that. The inner shell opens the files, so that what this one says about a
  # killed program doesn't end up on the screen.
  # shellcheck disable=SC2016
  around sh -c 'exec env --default-signal=INT,PIPE timeout "$1" script -qefc "$2" /dev/null < "$3/keys" > "$3/screen" 2>&1' \
    sh "${limit:-30}" "$command" "$c" 2> /dev/null &
  dialog_pid=$!
  exec 9> "$c/keys"
  seen=0 missed=
  while [ $# -gt 0 ]; do
    tries=0
    until found_at=$(tail -c "+$((seen + 1))" "$c/screen" | grep -aobF -m 1 -- "$1" | head -n 1 | cut -d : -f 1); [ -n "$found_at" ]; do
      kill -0 "$dialog_pid" 2> /dev/null || { echo "ended before: $1"; missed=1; break 2; }
      tries=$((tries + 1))
      [ "$tries" -lt "${patience:-500}" ] || { echo "never showed: $1"; missed=1; kill "$dialog_pid"; break 2; }
      sleep "${pause:-0.02}"
    done
    seen=$((seen + found_at + $(printf '%s' "$1" | wc -c)))
    # shellcheck disable=SC2059
    case $2 in
      HANG-UP) soon test -e "$c/hanging" && pkill -9 -f -- "^script -qefc .*$c" ;;
      'do '*) ${2#do } ;;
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
# The screen after the last line was redrawn: no carriage returns, no colours.
final_screen() { sed -e 's/\r$//' -e 's/.*\r//' -e "$colours" "$c/screen"; }
