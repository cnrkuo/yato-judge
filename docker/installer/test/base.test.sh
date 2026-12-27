#!/bin/sh
# Starting from a pipe, words on the screen, steps, the log, and stopping.
set -eu
. "$(dirname "$0")/harness.sh"

# ------------------------------------------------------------------- half the script
half_runs_nothing() {
  new_case half
  half=$(( $(wc -l < "$installer") / 2 ))
  head -n "$half" "$installer" |
    env CALLS="$c/calls" CASE="$c" PATH="$fake:/usr/bin:/bin" sh > /dev/null 2>&1 || true
  [ ! -s "$c/calls" ]
}

ok "load: half the script, runs nothing" half_runs_nothing

# ------------------------------------------------------------------------------ words
long_message() {
  new_case words
  part words <<'PART'
set_look
wrap '  - ' '    ' 'This Docker came from the snap store, which cannot read the files of YATO. If nothing else uses it, remove it.'
wrap '    ' '    ' "$(printf '臺北市立第一女子高級中學程式設計競賽練習平臺')/$(printf '%070d' 7) end"
PART
  part_plain words > "$c/said"
  cat > "$c/want" <<'WANT'
  - This Docker came from the snap store, which cannot read the files of YATO.
    If nothing else uses it, remove it.
WANT
  head -n 2 "$c/said" | diff "$c/want" - && tail -n 1 "$c/said" | grep -qx '    end'
}

marks() { # marks <locale> <terminal type>: the four signs, one after another
  new_case marks
  part marks <<'PART'
set_look
mark ok fine; mark note later; mark warn careful; mark bad wrong
PART
  run_with "$c" /nonexistent env LC_ALL="$1" TERM="$2" sh "$c/marks.sh" | sed 's/^  \([^ ]*\) .*/\1/' | tr '\n' ' '
}
unicode_marks() { [ "$(marks C.UTF-8 xterm)" = '✓ - ! ✗ ' ]; }
ascii_marks() { [ "$(marks C xterm)" = '+ - ! x ' ] && [ "$(marks C.UTF-8 linux)" = '+ - ! x ' ]; }

coloured() { grep -q "$(printf '\033')\[3" "$c/screen"; }
no_colour() {
  new_case colour
  part colour <<'PART'
set_look
mark ok fine
PART
  dialog "sh $c/colour.sh" && coloured || { echo 'no colour on a terminal'; return 1; }
  dialog "NO_COLOR=1 sh $c/colour.sh" && ! coloured || { echo 'colour despite NO_COLOR'; return 1; }
  part_plain colour > "$c/screen" && ! coloured
}

ok "words: a long message, wraps at 80 columns under its own text" long_message
ok "look: a terminal that can draw them, gets ✓ - ! ✗" unicode_marks
ok "look: no UTF-8 or the Linux console, gets + - ! x" ascii_marks
ok "look: NO_COLOR or no terminal, no colour" no_colour

# ------------------------------------------------------------------------------ steps
two_steps() {
  part steps <<'PART'
start_up
open_log
step 'Downloading YATO' 'The download did not finish'
detail '412 MB'
run /usr/bin/sleep 1.3
step_done 'YATO downloaded'
PART
}
echo '  ✓ YATO downloaded                         1 s' > "$tmp/one-step"
finished_step() {
  new_case step-live
  two_steps
  dialog "sh $c/steps.sh" || return 1
  grep -q -- '- Downloading YATO                        412 MB, [12] s' "$c/screen" &&
    final_screen | tr 2 1 | diff "$tmp/one-step" -
}
plain_step() {
  new_case step-plain
  two_steps
  part_plain steps > "$c/said" &&
    head -n 1 "$c/said" | grep -qx -- '  - Downloading YATO' && tail -n +2 "$c/said" | tr 2 1 | diff "$tmp/one-step" -
}
durations() {
  new_case durations
  part durations <<'PART'
duration 0; echo; duration 59; echo; duration 218; echo; duration 3600; echo
PART
  [ "$(part_plain durations | tr '\n' ,)" = '0 s,59 s,3 min 38 s,60 min 0 s,' ]
}
failed_step() {
  new_case step-fails
  part fails <<'PART'
start_up
open_log
stage=installing
step 'Downloading YATO' 'The download did not finish'
broken() { echo 'the reason'; false; echo 'went on'; }
run broken
echo 'the installer went on'
PART
  part_plain fails
}
stops_at_first_error() { says "$tmp/out" 'the reason' "$c/yato.log" && ! grep -q 'went on' "$tmp/out"; }

ok "step: finished, keeps one line with its time" finished_step
ok "step: no terminal, prints plain lines" plain_step
ok "step: the time, reads like a clock would be read" durations
refused_and "step: a command in it fails, says so and stops there" "The download did not finish" \
  stops_at_first_error failed_step

# -------------------------------------------------------------------------------- log
output_in_log() {
  new_case log
  part log <<'PART'
start_up
open_log
run echo 'from another program'
say 'from the installer'
PART
  [ "$(part_plain log)" = 'from the installer' ] && grep -qx 'from another program' "$c/yato.log"
}
log_private() {
  new_case log-private
  (umask 022; : > "$c/yato.log")
  part private <<'PART'
start_up
open_log
PART
  part_plain private && [ "$(stat -c %a "$c/yato.log")" = 600 ]
}
second_run() {
  new_case second-run
  part first <<'PART'
start_up
open_log
/usr/bin/sleep 9
PART
  part second <<'PART'
start_up
open_log
echo 'the second one went on'
PART
  part_plain first &
  first=$!
  soon [ -s "$c/yato.log" ] || return 1
  if part_plain second; then second=0; else second=1; fi
  kill "$first" 2> /dev/null; wait "$first" 2> /dev/null || true
  return "$second"
}
after_a_stop() { # a program of the run that was stopped is still at its work, until the second run waits for it
  new_case after-a-stop
  : > "$c/said"
  part first <<'PART'
start_up
open_log
timeout 9 sh -c 'until grep -q Waiting "$CASE/said"; do /usr/bin/sleep 0.05; done' >&4 2>&4 &
PART
  part second <<'PART'
start_up
open_log
echo 'the second one went on'
PART
  part_plain first && part_plain second > "$c/said" 2>&1 || { cat "$c/said"; return 1; }
  said '- Waiting for an earlier run of the installer to end' 'the second one went on'
}
after_a_run() { # nothing the first run started may still hold the log
  new_case after-a-run
  two_steps
  dialog "sh $c/steps.sh" && part_plain steps > /dev/null
}

ok "log: what other programs print, goes there and not to the screen" output_in_log
ok "log: only its owner can read it" log_private
refused "log: a second run at the same time, is told so" "already running on this server" second_run
ok "log: a run right after another, can start" after_a_run
ok "log: a run right after one that was stopped, waits for its last program" after_a_stop

# --------------------------------------------------------------------------- stopping
stop_early() {
  new_case stop-early
  part early <<'PART'
start_up
open_terminal
printf 'Site name: '
read_line
echo 'went on'
PART
  dialog "sh $c/early.sh" 'Site name: ' '\003' || status=$?
  cat "$c/screen"
  [ "$status" = 130 ]
}
stop_in_step() {
  new_case stop-step
  part step <<'PART'
start_up
open_log
stage=installing
step 'Downloading YATO' 'The download did not finish'
echo 'ready to be stopped'
run /usr/bin/sleep 5
echo 'went on'
PART
  dialog "sh $c/step.sh" 'ready to be stopped' '\003' || status=$?
  cat "$c/screen"
  [ "$status" = 130 ]
}
end_of_input() {
  new_case stop-eof
  part early <<'PART'
start_up
open_terminal
read_line
echo 'went on'
PART
  : > "$c/tty"
  run_with "$c" "$c/tty" sh "$c/early.sh"
}
stopped_early() { stop_early > "$tmp/stopped" 2>&1 && says "$tmp/stopped" 'Stopped. Nothing has changed on this server.' && ! grep -q 'went on' "$tmp/stopped"; }
stopped_in_step() {
  stop_in_step > "$tmp/stopped" 2>&1 &&
    says "$tmp/stopped" 'Stopped while downloading YATO. Run the same command again to continue.' && ! grep -q 'went on' "$tmp/stopped"
}
# A command fails where none should. Kept out of what done_testing looks through.
own_error() { # own_error <stage>
  new_case own-error
  part own-error <<PART
start_up
stage=$1
/usr/bin/false
echo 'went on'
PART
  if part_plain own-error > "$tmp/stopped" 2>&1 || grep -q 'went on' "$tmp/stopped"; then return 1; fi
  sed "$colours" "$tmp/stopped" | diff "$tmp/want" -
}
own_error_early() {
  cat > "$tmp/want" <<'WANT'
  ✗ The installer stopped because of an error in the installer itself.
Nothing has changed on this server.
Run the same command again. If it stops here again, report what it printed:
https://github.com/cnrkuo/yato-judge/issues
WANT
  own_error asking
}
own_error_later() {
  cat > "$tmp/want" <<'WANT'
  ✗ The installer stopped because of an error in the installer itself.
Run the same command again. If it stops here again, report what it printed:
https://github.com/cnrkuo/yato-judge/issues
WANT
  own_error installing
}
no_room() ( # as on a full disk
  new_case no-room
  export TMPDIR="$c/full"
  part no-room <<'PART'
start_up
echo 'went on'
PART
  if part_plain no-room > "$c/said" 2>&1; then return 1; fi
  says "$c/said" "✗ Nothing can be written to $c/full. The disk may be full, which \`df -h\` tells. Nothing has changed on this server." &&
    ! grep -q 'mktemp\|went on' "$c/said"
)
cleans_up() {
  new_case clean-up
  part tidy <<'PART'
start_up
echo "$work"
[ -d "$work" ] && [ "$(stat -c %a "$work")" = 700 ]
PART
  where=$(part_plain tidy) && [ -n "$where" ] && [ ! -e "$where" ]
}

ok "stopping: Ctrl-C before Enter, says that nothing has changed" stopped_early
ok "stopping: Ctrl-C in a step, names the step" stopped_in_step
refused "stopping: the terminal is gone at a question, ends the same way" \
  "Stopped. Nothing has changed on this server." end_of_input
ok "stopping: an error of the installer itself, says so and that nothing has changed" own_error_early
ok "stopping: an error of the installer itself after Enter, says how to go on" own_error_later
ok "stopping: no room for temporary files, says what may be the reason" no_room
ok "stopping: its temporary folder is private, and removed at the end" cleans_up

# ------------------------------------------------------------------------------ rights
asks_password_once() {
  new_case sudo-asks
  : > "$c/sudo-asks"
  part rights <<'PART'
start_up
become_admin
echo "sudo is [$sudo]"
PART
  dialog "sh $c/rights.sh" || return 1
  [ "$(grep -c '^sudo -v$' "$c/calls")" = 1 ] &&
    says "$c/screen" 'Installing needs administrator rights. Enter the password you log in with.' 'sudo is [sudo]'
}
no_password_needed() {
  new_case sudo-free
  part rights <<'PART'
start_up
become_admin
echo "sudo is [$sudo]"
PART
  [ "$(part_plain rights)" = 'sudo is [sudo]' ] && ! grep -q '^sudo -v$' "$c/calls"
}
keeps_password() {
  new_case sudo-keeps
  part rights <<'PART'
start_up
become_admin
/usr/bin/sleep 0.5
PART
  part_plain rights > /dev/null && [ "$(grep -c '^sudo -n -v$' "$c/calls")" -ge 2 ] || return 1
  # and stops with the installer
  sleep 0.2; before=$(wc -l < "$c/calls"); sleep 0.4; [ "$(wc -l < "$c/calls")" = "$before" ]
}
sudo_refuses() { # three wrong passwords, or an account that may not use it: sudo itself says which
  new_case sudo-refuses
  : > "$c/sudo-asks"
  echo 'sudo: 3 incorrect password attempts' > "$c/sudo-refuses"
  part rights <<'PART'
start_up
become_admin
PART
  if dialog "sh $c/rights.sh"; then return 1; fi
  says "$c/screen" 'sudo: 3 incorrect password attempts' "✗ sudo didn't give administrator rights." \
    'If the password was wrong, run the same command again. If this account may not use sudo, log in with one that may, or become root with `su -`.' \
    'Nothing has changed on this server.'
}
nobody_to_ask() {
  new_case sudo-nobody
  : > "$c/sudo-asks"
  part rights <<'PART'
start_up
become_admin
PART
  part_plain rights
}

ok "rights: sudo wants a password, asks once and says why" asks_password_once
ok "rights: sudo wants none, asks nothing" no_password_needed
ok "rights: sudo refuses, says what to do for either reason" sudo_refuses
ok "rights: a long install, keeps the password valid until it ends" keeps_password
refused "rights: sudo wants a password and nobody is there, says how" "Run it as root" nobody_to_ask

done_testing
