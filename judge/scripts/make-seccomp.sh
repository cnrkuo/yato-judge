#!/bin/sh
# Regenerates judge/seccomp.json: a pinned copy of Docker's default seccomp profile,
# plus the few calls nsjail needs that Docker only allows with CAP_SYS_ADMIN.
# The judge container does not have that capability once it runs (only its
# entrypoint does), so the profile grants those calls directly instead of
# falling back to "seccomp=unconfined".
#
#   sh judge/scripts/make-seccomp.sh
#
# Requires curl, jq and sha256sum. Check the result with
# judge/scripts/check-seccomp.sh <image>.
set -eu

# Docker's default profile lives in github.com/moby/profiles. Pinned like
# install-nsjail.sh pins nsjail: a different file is refused.
PROFILES_COMMIT="a0fa70805f742f7da15b367770d802ea2a86c68b"
DEFAULT_SHA256="3320527d4568265ac97a077609b1bfd4cfd0d789eeb9239b7e094b1526675406"
URL="https://raw.githubusercontent.com/moby/profiles/$PROFILES_COMMIT/seccomp/default.json"

# Allowed on top of Docker's default. Each is needed by nsjail to build a jail
# (found by removing them one at a time: without any of these the sandbox
# tests fail), and each is gated behind CAP_SYS_ADMIN in Docker's profile:
#   mount, umount2  assemble the jail's file system and drop the old root
#   pivot_root      enter the new root
#   sethostname     give the jail its own hostname (UTS namespace)
#   clone           create the jail's namespaces (flags the default profile refuses)
# Not needed, so not allowed: unshare, setns, clone3 (glibc falls back to clone).
# Docker keeps denying bpf, perf_event_open, fsopen & co. and the keyring calls.
EXTRA_SYSCALLS="mount umount2 pivot_root sethostname clone"

out="$(cd "$(dirname "$0")/.." && pwd)/seccomp.json"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

curl -fsSL "$URL" -o "$work/default.json"
actual="$(sha256sum "$work/default.json" | cut -d' ' -f1)"
if [ "$actual" != "$DEFAULT_SHA256" ]; then
  echo "make-seccomp: $URL has sha256 $actual, expected $DEFAULT_SHA256; refusing to use it" >&2
  exit 1
fi

jq --arg names "$EXTRA_SYSCALLS" \
  '.syscalls += [{names: ($names | split(" ")), action: "SCMP_ACT_ALLOW"}]' \
  "$work/default.json" > "$work/seccomp.json"
mv "$work/seccomp.json" "$out"
echo "wrote $out"
