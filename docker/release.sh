#!/bin/sh
# What a release does, for .github/workflows/release.yaml.
#
#   sh docker/release.sh version <git-ref>    the version to build (0.0.0 for a dry run)
#   sh docker/release.sh is-latest <version>  reads `git ls-remote --tags --refs`
#   sh docker/release.sh installer <version>  prints install.sh
#   sh docker/release.sh bundle <version> <dir>
#       writes <dir>/yato-v<version>.tar.gz, what a server needs to run it,
#       and <dir>/install.sh
#   sh docker/release.sh publish <version> <bundle>
#       pushes the local yato/*:latest images and creates the GitHub release
#   sh docker/release.sh size <version>
#       asks the registries how much an install downloads, and warns on the
#       workflow's page when the installer says something else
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

# One file from the parts in docker/installer: install.sh, which stays on the
# server as the `yato` command. The last part runs it, so nothing happens when
# only half of it arrives through a pipe.
installer() {
  for part in base settings network checks rules questions review caddy steps site command main; do
    cat "$root/docker/installer/$part.sh"
    if [ "$part" != main ]; then echo; fi
  done | sed "s/@VERSION@/$1/g"
}

bundle() {
  stage=$(mktemp -d)
  trap 'rm -rf "$stage"' EXIT
  mkdir -p "$stage/yato/docker" "$stage/yato/judge" "$stage/yato/caddy/certs" "$2"
  release_compose "$1" > "$stage/yato/compose.prod.yaml"
  cp "$root/LICENSE" "$stage/yato/"
  cp "$root/docker/prod.sh" "$stage/yato/docker/"
  cp "$root/judge/seccomp.json" "$stage/yato/judge/"
  : > "$stage/yato/caddy/certs/.keep"
  installer "$1" > "$2/install.sh"
  chmod 755 "$2/install.sh"
  cp -p "$2/install.sh" "$stage/yato/docker/yato.sh"
  tar -czf "$2/yato-v$1.tar.gz" --owner=0 --group=0 -C "$stage" yato
  echo "$2/yato-v$1.tar.gz"
}

publish() {
  [ "$1" != 0.0.0 ] || die "a dry run publishes nothing"
  installer=$(dirname "$2")/install.sh
  # Everything that can refuse the release comes before the first push.
  docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' yato/web:latest |
    grep -qxF "YATO_VERSION=$1" || die "yato/web:latest was not built as version $1"
  # Not piped straight in: no tags would make an old patch look like the newest.
  tags=$(git -C "$root" ls-remote --tags --refs origin) || die "cannot list the tags on origin"
  newest=false
  if printf '%s\n' "$tags" | is_latest "$1"; then newest=true; fi

  push_images "$1"
  if [ "$newest" = true ]; then push_images latest; fi

  if gh release view "v$1" > /dev/null 2>&1; then
    gh release upload "v$1" "$2" "$installer" --clobber
    # A job killed while creating the release leaves it as a draft.
    gh release edit "v$1" --draft=false --latest="$newest"
  else
    gh release create "v$1" "$2" "$installer" --verify-tag --generate-notes --latest="$newest" --notes \
      "Install: curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
Back up the database first. To upgrade, run the installer again in the same directory; it keeps .env.production."
  fi
}

push_images() { # push_images <tag>
  for name in api web judge; do
    docker tag "yato/$name:latest" "$registry/$name:$1"
    docker push "$registry/$name:$1"
  done
}

# A layer that several images share is downloaded once.
size() {
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  for image in $(release_compose "$1" | sed -n 's/^ *image: *//p' | sed 's/\${[A-Z_]*:-\([^}]*\)}/\1/g'); do
    docker manifest inspect -v "$image" >> "$work/manifests" || die "cannot ask the registry about $image"
  done
  real=$(jq -s '[flatten[] | select(.Descriptor.platform | .os == "linux" and .architecture == "amd64") |
    (.OCIManifest // .SchemaV2Manifest).layers[]] | unique_by(.digest) | map(.size) | add' "$work/manifests")
  said=$(sed -n "s/^download_size='\(.*\) GB'$/\1/p" "$root/docker/installer/review.sh")
  awk -v real="$real" -v said="$said" 'BEGIN {
    off = real / 1e9 / said
    if (off > 0.85 && off < 1.15) printf "An install downloads %.1f GB, and the installer says so.\n", real / 1e9
    else printf "::warning file=docker/installer/review.sh::An install downloads %.1f GB, but the installer says %s GB. Change download_size.\n", real / 1e9, said
  }'
}

case "${1:-}" in
  version) version "${2:?usage: release.sh version <git-ref>}" ;;
  is-latest) is_latest "${2:?usage: release.sh is-latest <version>}" ;;
  installer) installer "${2:?usage: release.sh installer <version>}" ;;
  bundle) bundle "${2:?usage: release.sh bundle <version> <dir>}" "${3:?usage: release.sh bundle <version> <dir>}" ;;
  publish) publish "${2:?usage: release.sh publish <version> <bundle>}" "${3:?usage: release.sh publish <version> <bundle>}" ;;
  size) size "${2:?usage: release.sh size <version>}" ;;
  *) die "usage: release.sh version|is-latest|installer|bundle|publish|size <argument…>" ;;
esac
