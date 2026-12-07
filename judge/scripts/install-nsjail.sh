#!/usr/bin/env bash
# Builds nsjail from a pinned upstream commit and installs it.
#
#   sudo judge/scripts/install-nsjail.sh            # installs to /usr/local/bin
#   PREFIX=/opt/nsjail judge/scripts/install-nsjail.sh
#
# nsjail is not packaged for Debian/Ubuntu, so it is built from source.
# Requires: apt (for the build dependencies), git, a C++20 compiler.
set -euo pipefail

# Release 3.6 turns --rlimit_stack inf into a finite limit; the fix
# (dc5338c) is on master only, so follow master.
# renovate: datasource=git-refs depName=https://github.com/google/nsjail
NSJAIL_BRANCH="master"
NSJAIL_COMMIT="5074e64bbf9897ad6adde18a2d046c08915d299d"
PREFIX="${PREFIX:-/usr/local}"

if command -v apt-get >/dev/null; then
  DEBIAN_FRONTEND=noninteractive apt-get install -y -q \
    git make g++ pkg-config bison flex protobuf-compiler libprotobuf-dev libnl-route-3-dev
fi

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT
# Fetching by hash, git refuses anything but that commit.
git init -q "$workdir/nsjail"
git -C "$workdir/nsjail" fetch -q --depth 1 https://github.com/google/nsjail.git "$NSJAIL_COMMIT"
git -C "$workdir/nsjail" checkout -q FETCH_HEAD
git -C "$workdir/nsjail" submodule update -q --init --depth 1
make -C "$workdir/nsjail" -j"$(nproc)"
install -D -m 0755 "$workdir/nsjail/nsjail" "$PREFIX/bin/nsjail"
echo "installed $PREFIX/bin/nsjail ($NSJAIL_BRANCH at ${NSJAIL_COMMIT:0:7})"
