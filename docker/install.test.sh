#!/bin/sh
# Tests the installer: every part in docker/installer/test, side by side.
#   sh docker/install.test.sh
# One part alone: sh docker/installer/test/checks.test.sh
set -eu
cd "$(dirname "$0")/installer/test"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
for part in *.test.sh; do
  { sh "$part" > "$out/$part.said" 2>&1 || : > "$out/$part.failed"; } &
done
wait
cat "$out"/*.said
for part in "$out"/*.failed; do
  if [ -e "$part" ]; then exit 1; fi
done
