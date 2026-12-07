#!/bin/sh
# The judge's integration tests, run in its image: real jails with nsjail
# and yato-init, compilers and testlib.h, as the judge uses them. Arguments
# go to every test binary (e.g. -test.v, -test.run Pattern).
#
#   judge-selftest [go test flags…]
#
# The last line is "judge-selftest: <n> failed"; the exit status is 0 only
# when every package passed.
set -u
tests=/usr/local/libexec/yato-judge/tests
failed=0
cd /tmp
for binary in "$tests"/*.test; do
  name="$(basename "$binary" .test)"
  if YATO_REQUIRE_JAIL=1 "$binary" "$@"; then
    echo "judge-selftest: $name ok"
  else
    echo "judge-selftest: $name FAILED"
    failed=$((failed + 1))
  fi
done
echo "judge-selftest: $failed failed"
[ "$failed" -eq 0 ]
