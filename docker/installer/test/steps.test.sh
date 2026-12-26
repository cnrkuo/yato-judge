#!/bin/sh
# What the installer does to the server.
set -eu
. "$(dirname "$0")/harness.sh"

# ------------------------------------------------------------------------- kernel
kernel_written() {
  new_case kernel
  quiet
  [ "$(cat "$c/sysctl/99-yato.conf")" = 'kernel.apparmor_restrict_unprivileged_userns = 0' ] &&
    grep -q 'sysctl --system' "$c/calls"
}

kernel_untouched() {
  for spec in "ubuntu 22.04 jammy" "debian 12 bookworm"; do
    # shellcheck disable=SC2086
    set -- $spec
    new_case "kernel-$1-$2"
    os_release "$c" "$1" "$2" "$3"
    quiet || return 1
    [ ! -e "$c/sysctl/99-yato.conf" ] || return 1
    ! grep -q 'sysctl --system' "$c/calls" || return 1
  done
}

ok "kernel: Ubuntu 24.04, writes the setting" kernel_written
ok "kernel: Ubuntu 22.04 and Debian 12, write nothing" kernel_untouched

# ------------------------------------------------------------------------- docker
docker_installed() {
  new_case docker-install
  : > "$c/no-docker"
  quiet
}

docker_from_repo() {
  docker_installed &&
    grep -q '/etc/apt/keyrings/docker.asc' "$c/calls" &&
    grep -q 'https://download.docker.com/linux/ubuntu noble stable' "$c/etc-tee" &&
    grep -q 'apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin' "$c/calls"
}

compose_missing_refused() {
  new_case compose-missing
  : > "$c/no-compose"
  quiet
}

ok "docker: missing, installs from Docker's repository" docker_from_repo
refused "docker: without Compose, names the plugin" "docker-compose-plugin" compose_missing_refused

# ----------------------------------------------------------------------- download
download_refused() {
  new_case download
  echo releases.test > "$c/silent"
  run_at "$c" --dir "$c/opt" --yes --site-name Test --access lan --tls internal
}

download_touches_nothing() { [ ! -e "$c/opt" ]; }

refused_and "download: fails, touches nothing" "releases.test doesn't answer" download_touches_nothing download_refused

# -------------------------------------------------------------------------- firewall
firewall_open() {
  new_case firewall
  : > "$c/ufw-active"
  quiet &&
    grep -q 'ufw allow 80/tcp' "$c/calls" &&
    grep -q 'ufw allow 443/tcp' "$c/calls"
}

firewall_open_already() {
  firewall_open && : > "$c/calls" && install --yes > "$c/said" 2>&1 &&
    ! grep -q 'ufw allow' "$c/calls" && ! grep -q 'in the firewall' "$c/said"
}

ok "firewall: active ufw, opens 80 and 443" firewall_open
ok "firewall: both ports open already, leaves it alone" firewall_open_already

exit "$failed"
