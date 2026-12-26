#!/bin/sh
# Starting from a pipe.
set -eu
. "$(dirname "$0")/harness.sh"

# ------------------------------------------------------------------- half the script
half_runs_nothing() {
  new_case half
  half=$(( $(wc -l < "$installer") / 2 ))
  head -n "$half" "$installer" |
    env CALLS="$c/calls" CASE="$c" PATH="$tmp/bin:/usr/bin:/bin" sh > /dev/null 2>&1 || true
  [ ! -s "$c/calls" ]
}

ok "load: half the script, runs nothing" half_runs_nothing

exit "$failed"
