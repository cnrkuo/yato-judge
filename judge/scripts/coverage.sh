#!/bin/sh
# Measures the judge's line and branch coverage: builds an instrumented image,
# runs its self-test with the judge container's privileges, and writes HTML
# and lcov reports to coverage/judge. Fails when the self-test fails or line
# coverage drops below the threshold.
#
#   sh judge/scripts/coverage.sh
#
# YATO_CHECK_DOCKER_OPTS adds options to `docker run`, e.g.
# `--security-opt label=disable` on an SELinux host.
set -eu

root="$(cd "$(dirname "$0")/../.." && pwd)"
image="yato/judge:coverage"
out="$root/coverage/judge"
# Just below the coverage on 2026-12-07; raise it as tests are added.
min_lines=65

export BUILD_CA_CERT="${BUILD_CA_CERT:-}"
docker build -q -f "$root/judge/Dockerfile" --target coverage --build-arg JUDGE_COVERAGE=ON \
  --secret id=ca,env=BUILD_CA_CERT -t "$image" "$root" > /dev/null

rm -rf "$out"
mkdir -p "$out"
# The self-test and gcovr run as the judge's uid.
chmod 0777 "$out"
# shellcheck disable=SC2086 # the extra options are meant to be split
docker run --rm --cap-drop ALL --cap-add SYS_ADMIN --cap-add CHOWN --cap-add SETUID --cap-add SETGID \
  --cap-add SETPCAP --security-opt no-new-privileges --security-opt "seccomp=$root/judge/seccomp.json" \
  --security-opt apparmor=unconfined --security-opt systempaths=unconfined ${YATO_CHECK_DOCKER_OPTS:-} \
  -v "$out:/coverage" "$image" sh -c '
    judge-selftest > /coverage/selftest.log 2>&1
    status=$?
    tail -3 /coverage/selftest.log
    gcovr --root /src/judge --object-directory /src/build --filter /src/judge/src/ \
      --exclude-unreachable-branches --exclude-throw-branches \
      --html-details /coverage/index.html --lcov /coverage/lcov.info \
      --print-summary --fail-under-line "$1" || status=$?
    # /src has the repository'"'"'s layout; Codecov needs repository paths.
    sed -i "s|^SF:/src/|SF:|" /coverage/lcov.info
    exit "$status"
  ' coverage "$min_lines"
