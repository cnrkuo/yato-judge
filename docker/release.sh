#!/bin/sh
# What a release does, for .github/workflows/release.yaml.
#
#   sh docker/release.sh version <git-ref>    the version to build (0.0.0 for a dry run)
#   sh docker/release.sh is-latest <version>  reads `git ls-remote --tags --refs`
set -eu

die() { echo "release: $*" >&2; exit 1; }

# A release is a tag vX.Y.Z; any other tag is a mistake, not a dry run.
version() {
  case "$1" in
    refs/tags/*)
      printf '%s\n' "$1" | grep -qE '^refs/tags/v[0-9]+\.[0-9]+\.[0-9]+$' || die "$1 is not a vX.Y.Z tag"
      [ "$1" != refs/tags/v0.0.0 ] || die "v0.0.0 stands for an unreleased build"
      echo "${1#refs/tags/v}"
      ;;
    *) echo 0.0.0 ;;
  esac
}

# Whether no release tag on stdin is higher than this version.
is_latest() {
  highest=$({ sed -nE 's|^.*refs/tags/v([0-9]+\.[0-9]+\.[0-9]+)$|\1|p'; echo "$1"; } | sort -V | tail -n 1)
  [ "$highest" = "$1" ]
}

case "${1:-}" in
  version) version "${2:?usage: release.sh version <git-ref>}" ;;
  is-latest) is_latest "${2:?usage: release.sh is-latest <version>}" ;;
  *) die "usage: release.sh version|is-latest <argument>" ;;
esac
