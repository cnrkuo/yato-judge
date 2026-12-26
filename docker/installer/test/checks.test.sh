#!/bin/sh
# What the server must be.
set -eu
. "$(dirname "$0")/harness.sh"

# ---------------------------------------------------------------- supported systems
system_passes() {
  for spec in "ubuntu 22.04 jammy" "ubuntu 24.04 noble" "ubuntu 26.04 resolute" \
              "debian 12 bookworm" "debian 13 trixie"; do
    # shellcheck disable=SC2086
    set -- $spec
    new_case "os-$1-$2"
    os_release "$c" "$1" "$2" "$3"
    quiet || return 1
  done
}

fedora_refused() {
  new_case fedora
  os_release "$c" fedora 41 ""
  quiet
}

aarch64_refused() {
  new_case aarch64
  (
    YATO_OS_RELEASE="$c/os-release"
    export YATO_OS_RELEASE
    . "$tmp/lib.sh"
    machine() { echo aarch64; }
    check_system
  )
}

privilege_refused() {
  new_case privilege
  mkdir -p "$c/min"
  printf '#!/bin/sh\necho 1000\n' > "$c/min/id"
  chmod +x "$c/min/id"
  env PATH="$c/min" /bin/sh "$installer" --dir "$c/opt" --bundle "$bundle" \
    --yes --site-name Test --access lan --tls internal
}

ok "system: Ubuntu 22.04, 24.04, 26.04 and Debian 12, 13 pass" system_passes
refused "system: Fedora 41, lists the supported systems" "supported: Ubuntu 22.04" fedora_refused
refused "system: aarch64, says x86_64" "on aarch64" aarch64_refused
refused "privileges: a user without sudo, says how" "run it as root or install sudo" privilege_refused

exit "$failed"
