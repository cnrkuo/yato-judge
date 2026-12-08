#!/bin/sh
# What a release does, for .github/workflows/release.yaml.
#
#   sh docker/release.sh version <git-ref>    the version to build (0.0.0 for a dry run)
#   sh docker/release.sh is-latest <version>  reads `git ls-remote --tags --refs`
#   sh docker/release.sh bundle <version> <dir>
#       writes <dir>/yato-v<version>.tar.gz, what a server needs to run it
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
registry=ghcr.io/cnrkuo/yato-judge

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

# compose.prod.yaml for a server: the published images of one version, and
# nothing to build. A dropped block ends at the next line indented no deeper.
release_compose() {
  awk '
    { indent = match($0, /[^ ]/) - 1 }
    skip >= 0 && (indent < 0 || indent > skip) { next }
    { skip = -1 }
    /^ *build:$/ || /^secrets:$/ { skip = indent; next }
    { print }
  ' skip=-1 "$root/compose.prod.yaml" |
    sed -e "s|\${YATO_IMAGES:-yato}|\${YATO_IMAGES:-$registry}|" -e "s|\${YATO_TAG:-latest}|\${YATO_TAG:-$1}|"
}

bundle() {
  stage=$(mktemp -d)
  trap 'rm -rf "$stage"' EXIT
  mkdir -p "$stage/yato/docker" "$stage/yato/judge" "$2"
  release_compose "$1" > "$stage/yato/compose.prod.yaml"
  cp "$root/LICENSE" "$stage/yato/"
  cp "$root/docker/prod.sh" "$stage/yato/docker/"
  cp "$root/judge/seccomp.json" "$stage/yato/judge/"
  tar -czf "$2/yato-v$1.tar.gz" --owner=0 --group=0 -C "$stage" yato
  echo "$2/yato-v$1.tar.gz"
}

case "${1:-}" in
  version) version "${2:?usage: release.sh version <git-ref>}" ;;
  is-latest) is_latest "${2:?usage: release.sh is-latest <version>}" ;;
  bundle) bundle "${2:?usage: release.sh bundle <version> <dir>}" "${3:?usage: release.sh bundle <version> <dir>}" ;;
  *) die "usage: release.sh version|is-latest|bundle <argument…>" ;;
esac
