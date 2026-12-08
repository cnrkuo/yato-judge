#!/bin/sh
# Tests docker/release.sh and the guard in docker/prod.sh.
#   sh docker/release.test.sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
failed=0
ok() { # ok <name> <command…>: the command succeeds
  name=$1; shift
  if "$@" > "$tmp/out" 2>&1; then echo "ok   $name"; else echo "FAIL $name"; cat "$tmp/out"; failed=1; fi
}
no() { # no <name> <command…>: the command fails
  name=$1; shift
  if "$@" > "$tmp/out" 2>&1; then echo "FAIL $name"; failed=1; else echo "ok   $name"; fi
}
version_is() { [ "$(sh docker/release.sh version "$1")" = "$2" ]; }
tags() { for t in "$@"; do printf '0000\trefs/tags/%s\n' "$t"; done; }
latest() { v=$1; shift; tags "$@" | sh docker/release.sh is-latest "$v"; }

ok "tag gives its version" version_is refs/tags/v1.2.3 1.2.3
ok "branch is a dry run" version_is refs/heads/master 0.0.0
ok "pull request is a dry run" version_is refs/pull/7/merge 0.0.0
no "pre-release tag refused" sh docker/release.sh version refs/tags/v1.2.0-rc1
no "short tag refused" sh docker/release.sh version refs/tags/v1.2
no "v0.0.0 refused" sh docker/release.sh version refs/tags/v0.0.0

ok "highest is latest" latest 1.10.0 v1.9.0 v1.10.0
no "older patch is not latest" latest 1.1.1 v1.1.0 v1.1.1 v1.2.0
ok "other tags ignored" latest 1.2.0 v1.2.0 v2.0.0-rc1 nightly

exit "$failed"
