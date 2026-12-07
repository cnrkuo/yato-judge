#!/bin/sh
# Checks judge/seccomp.json against a built judge image:
#   (a) the judge's self-test passes under it, as an unprivileged uid with no
#       capabilities, so nsjail has what it needs;
#   (b) it is not "unconfined": add_key, which Docker's default profile denies
#       and the kernel allows an unprivileged process, fails with EPERM.
#
#   sh judge/scripts/check-seccomp.sh <image>
#
# YATO_CHECK_DOCKER_OPTS adds options to `docker run`, e.g.
# `--security-opt label=disable` on an SELinux host.
set -eu
image="${1:?usage: check-seccomp.sh <image>}"
profile="$(cd "$(dirname "$0")/.." && pwd)/seccomp.json"
[ -f "$profile" ] || { echo "check-seccomp: $profile does not exist" >&2; exit 1; }

run() { # run <entrypoint> [args…]
  entrypoint="$1"
  shift
  # shellcheck disable=SC2086 # the extra options are meant to be split
  docker run --rm --user 10001:10001 --cap-drop ALL --security-opt no-new-privileges \
    --security-opt apparmor=unconfined --security-opt systempaths=unconfined \
    --security-opt "seccomp=$profile" ${YATO_CHECK_DOCKER_OPTS:-} \
    --entrypoint "$entrypoint" "$image" "$@"
}

echo "check-seccomp: (a) judge-selftest under $profile"
output="$(run judge-selftest 2>&1)" || true
printf '%s\n' "$output" | tail -4
printf '%s\n' "$output" | grep -q '^judge-selftest: 0 failed$' || { echo "check-seccomp: FAIL: self-test failed" >&2; exit 1; }

echo "check-seccomp: (b) add_key is still denied"
errno="$(run python3 -c '
import ctypes, os, platform
number = {"x86_64": 248, "aarch64": 217}[platform.machine()]
libc = ctypes.CDLL(None, use_errno=True)
libc.syscall(number, b"user", b"x", b"y", 1, 0)
print(os.strerror(ctypes.get_errno()))
')"
[ "$errno" = "Operation not permitted" ] || { echo "check-seccomp: FAIL: add_key gave \"$errno\", expected EPERM" >&2; exit 1; }
echo "check-seccomp: ok"
