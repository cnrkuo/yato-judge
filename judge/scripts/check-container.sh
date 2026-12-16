#!/bin/sh
# Checks that the judge container is unprivileged.
#
#   sh judge/scripts/check-container.sh static <compose-file> [env-file]
#       the compose file gives the judge only what the design allows (needs
#       `docker compose config`, nothing built)
#   sh judge/scripts/check-container.sh run <compose-file> [env-file]
#       the built image behaves: uid, capabilities, memory cgroup, upgrade,
#       restart, fallback, non-root start (needs Docker and the built image)
#
# YATO_CHECK_DOCKER_OPTS adds options to the plain `docker run` cases, e.g.
# `--security-opt label=disable` on an SELinux host.
set -eu

mode="${1:?usage: check-container.sh static|run <compose-file> [env-file]}"
file="${2:?usage: check-container.sh static|run <compose-file> [env-file]}"
env_file="${3:-}"
here="$(cd "$(dirname "$0")/.." && pwd)"
export BUILD_CA_CERT="${BUILD_CA_CERT-}"

compose() {
  if [ -n "$env_file" ]; then
    docker compose -f "$file" --env-file "$env_file" "$@"
  else
    docker compose -f "$file" "$@"
  fi
}

failed=0
pass() { echo "ok   $1"; }
fail() {
  echo "FAIL $1: $2" >&2
  failed=1
}

# ---------------------------------------------------------------- static
check_static() {
  problems="$(compose config --format json | jq -r '
    .services.judge as $j
    | ($j.security_opt // []) as $opts
    | [
        (if $j.cgroup != null then "judge sets cgroup: \($j.cgroup)" else empty end),
        (if ($j.privileged // false) then "judge is privileged" else empty end),
        (if any($j.volumes[]?; .target == "/sys/fs/cgroup") then "judge mounts /sys/fs/cgroup" else empty end),
        (if ($j.cap_drop // []) != ["ALL"] then "judge cap_drop is not [ALL]" else empty end),
        (if (($j.cap_add // []) | sort) != ["CHOWN", "SETGID", "SETPCAP", "SETUID", "SYS_ADMIN"]
         then "judge cap_add is not exactly SYS_ADMIN CHOWN SETUID SETGID SETPCAP" else empty end),
        (if any($opts[]; startswith("no-new-privileges")) | not then "judge lacks no-new-privileges" else empty end),
        (if ($opts | index("systempaths=unconfined")) == null then "judge lacks systempaths=unconfined" else empty end),
        (if any($opts[]; . == "seccomp=unconfined") then "judge uses seccomp=unconfined" else empty end),
        (if any($opts[]; startswith("seccomp=") and . != "seccomp=unconfined") | not then "judge has no seccomp profile" else empty end),
        (if ($j.networks // {} | keys) != ["judge"] then "judge networks are not exactly [judge]" else empty end),
        (if (.networks.judge.internal // false) != true then "network judge is not internal" else empty end),
        (if ((.services.api.networks // {}) | keys | sort) != ["default", "judge"] then "api is not on default and judge" else empty end),
        (if $j.mem_limit == null then "judge has no mem_limit" else empty end),
        (if $j.pids_limit == null then "judge has no pids_limit" else empty end)
      ] | .[]')"
  if [ -n "$problems" ]; then
    printf '%s\n' "$problems" | while IFS= read -r line; do fail "static $file" "$line"; done
    failed=1
  else
    pass "static $file"
  fi
}

# ---------------------------------------------------------------- run
image() { compose config --format json | jq -r '.services.judge.image'; }

# Options for the plain `docker run` cases: the security options of the compose
# file's judge service are not all expressible there, so state the essentials.
docker_opts() {
  # shellcheck disable=SC2086 # the extra options are meant to be split
  echo "--security-opt no-new-privileges --security-opt apparmor=unconfined --security-opt systempaths=unconfined --security-opt seccomp=$here/seccomp.json ${YATO_CHECK_DOCKER_OPTS:-}"
}

judge_run() { compose run --rm --no-deps -T judge "$@"; }

case_identity() {
  out="$(judge_run sh -c 'id -u; grep -E "^(CapEff|CapBnd|NoNewPrivs)" /proc/self/status' 2>&1)" || true
  want="10001
CapEff:	0000000000000000
CapBnd:	0000000000000000
NoNewPrivs:	1"
  if [ "$(printf '%s\n' "$out" | tail -4)" = "$want" ]; then pass identity; else fail identity "got: $out"; fi
}

case_selftest() {
  # -test.v names every skipped test; with a memory cgroup, none may skip.
  out="$(judge_run judge-selftest -test.v 2>&1)" || true
  if ! printf '%s\n' "$out" | grep -q '\[judge tests\] memory: cgroup v2'; then
    fail selftest "no memory cgroup: $(printf '%s\n' "$out" | grep -E 'memory:|warning' | head -2)"
  elif printf '%s\n' "$out" | grep -q '^--- SKIP'; then
    fail selftest "tests were skipped: $(printf '%s\n' "$out" | grep -A1 '^--- SKIP' | head -4)"
  elif ! printf '%s\n' "$out" | grep -q '^judge-selftest: 0 failed$'; then
    fail selftest "$(printf '%s\n' "$out" | grep -E '^--- FAIL|_test\.go:' | head -10; printf '%s\n' "$out" | tail -5)"
  else
    pass selftest
  fi
}

case_upgrade() {
  volume="yato-check-upgrade-$$"
  img="$(image)"
  docker volume create "$volume" > /dev/null
  docker run --rm -u 0 -v "$volume:/d" --entrypoint sh "$img" -c 'mkdir -p /d/cache && touch /d/cache/old && chown -R 0:0 /d' > /dev/null
  out="$(compose run --rm --no-deps -T -v "$volume:/var/lib/yato-judge" judge sh -c \
    'stat -c %u /var/lib/yato-judge; stat -c %u /var/lib/yato-judge/cache/old; touch /var/lib/yato-judge/new && echo writable' 2>&1)" || true
  docker volume rm "$volume" > /dev/null 2>&1 || true
  if [ "$(printf '%s\n' "$out" | tail -3)" = "10001
10001
writable" ]; then pass upgrade; else fail upgrade "got: $out"; fi
}

case_restart() {
  cid="$(compose run -d --no-deps judge sleep 300 2> /dev/null | tail -1)"
  sleep 2
  docker restart "$cid" > /dev/null
  sleep 2
  out="$(docker exec -u 10001 "$cid" sh -c 'cat /proc/1/cgroup; test -w /sys/fs/cgroup/judge && echo writable' 2>&1)" || true
  docker rm -f "$cid" > /dev/null 2>&1 || true
  if [ "$out" = "0::/judge/daemon
writable" ]; then pass restart; else fail restart "got: $out"; fi
}

case_fallback() {
  # No SYS_ADMIN: the cgroup cannot be delegated, the judge must carry on without.
  # shellcheck disable=SC2046 # docker_opts is meant to be split
  out="$(docker run --rm --cap-drop ALL --cap-add CHOWN --cap-add SETUID --cap-add SETGID --cap-add SETPCAP \
    $(docker_opts) "$(image)" judge-selftest 2>&1)" || true
  if ! printf '%s\n' "$out" | grep -q '^docker-entrypoint: warning:'; then
    fail fallback "no start-up warning: $(printf '%s\n' "$out" | head -3)"
  elif ! printf '%s\n' "$out" | grep -q 'memory: rlimits only'; then
    fail fallback "judge did not fall back to rlimits"
  elif ! printf '%s\n' "$out" | grep -q '^judge-selftest: 0 failed$'; then
    fail fallback "$(printf '%s\n' "$out" | grep -E '^--- FAIL|_test\.go:' | head -10; printf '%s\n' "$out" | tail -5)"
  else
    pass fallback
  fi
}

case_non_root() {
  # shellcheck disable=SC2046 # docker_opts is meant to be split
  out="$(docker run --rm --user 10001:10001 --cap-drop ALL $(docker_opts) "$(image)" sh -c 'id -u' 2>&1)" || true
  if [ "$out" = "10001" ]; then pass non-root; else fail non-root "got: $out"; fi
}

case "$mode" in
  static) check_static ;;
  run)
    case_identity
    case_selftest
    case_upgrade
    case_restart
    case_fallback
    case_non_root
    ;;
  *)
    echo "usage: check-container.sh static|run <compose-file> [env-file]" >&2
    exit 2
    ;;
esac
exit "$failed"
