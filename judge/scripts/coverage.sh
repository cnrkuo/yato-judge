#!/bin/sh
# Measures the judge's line coverage: builds the coverage image, runs every
# Go test in it (unit tests and the integration tests, which need real jails)
# with the judge container's privileges, and writes an HTML report and LCOV
# to coverage/judge. Fails when a test fails or line coverage drops below the
# threshold.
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
min_lines=82

export BUILD_CA_CERT="${BUILD_CA_CERT:-}"
docker build -q -f "$root/judge/Dockerfile" --target coverage \
  --secret id=ca,env=BUILD_CA_CERT -t "$image" "$root" > /dev/null

rm -rf "$out"
mkdir -p "$out"
# The tests run as the judge's uid.
chmod 0777 "$out"
# shellcheck disable=SC2086 # the extra options are meant to be split
docker run --rm --cap-drop ALL --cap-add SYS_ADMIN --cap-add CHOWN --cap-add SETUID --cap-add SETGID \
  --cap-add SETPCAP --security-opt no-new-privileges --security-opt "seccomp=$root/judge/seccomp.json" \
  --security-opt apparmor=unconfined --security-opt systempaths=unconfined ${YATO_CHECK_DOCKER_OPTS:-} \
  -v "$out:/coverage" "$image" sh -c '
    cd /src/judge
    # jailtest is test support, not the judge.
    packages="$(go list ./... | grep -v /jailtest | paste -sd , -)"
    YATO_REQUIRE_JAIL=1 go test -count=1 -covermode=atomic -coverpkg="$packages" -coverprofile=/coverage/cover.out ./... \
      > /coverage/test.log 2>&1
    status=$?
    grep -E "^(ok|FAIL|---|panic)|memory:" /coverage/test.log | sed "s/\tcoverage: .*//"
    [ -s /coverage/cover.out ] && go tool cover -html=/coverage/cover.out -o /coverage/index.html
    exit "$status"
  '

# Go profiles blocks of a file; LCOV wants lines, under repository paths. A
# line counts as run when any block over it ran (a block appears once per
# test binary).
awk -v min="$min_lines" '
  NR == 1 { next }
  {
    split($1, at, ":"); file = at[1]; sub("^github.com/cnrkuo/yato-judge/", "", file)
    split(at[2], span, ","); split(span[1], from, "."); split(span[2], to, ".")
    files[file] = 1
    for (line = from[1] + 0; line <= to[1] + 0; line++) {
      key = file SUBSEP line
      if (!(key in hits) || $3 > hits[key]) hits[key] = $3
    }
  }
  END {
    for (key in hits) {
      split(key, part, SUBSEP)
      lines[part[1]] = lines[part[1]] " " part[2]
    }
    for (file in files) {
      print "SF:" file
      n = split(substr(lines[file], 2), numbers, " ")
      found = 0; hit = 0
      for (i = 1; i <= n; i++) {
        count = hits[file SUBSEP numbers[i]]
        print "DA:" numbers[i] "," count
        found++; if (count > 0) hit++
      }
      print "LF:" found; print "LH:" hit; print "end_of_record"
      all_found += found; all_hit += hit
    }
    percent = all_found ? 100 * all_hit / all_found : 0
    printf "judge coverage: %.1f%% of lines (%d of %d), floor %d%%\n", percent, all_hit, all_found, min > "/dev/stderr"
    exit percent < min
  }
' "$out/cover.out" > "$out/lcov.info"
