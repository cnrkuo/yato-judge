#!/bin/sh
# What the installer does to the server, step by step.
set -eu
. "$(dirname "$0")/harness.sh"

owner='--owner-username mrchen --owner-email mrchen@school.edu'
owner_password() ( export YATO_OWNER_PASSWORD=s3cret-1; "$@" )

# ----------------------------------------------------------------------- the whole way
only_steps() { # nothing other programs print reaches the screen
  new_case only-steps
  : > "$c/no-docker"
  echo '{"id":"Image x","status":"Working","text":"Pulling"}' > "$c/pull-json"
  fresh || return 1
  cat > "$c/want" <<'WANT'
  - Preparing this server
  - Installing Docker
  ✓ Docker installed                        0 s
  - Downloading YATO
  ✓ YATO downloaded                         0 s
  - Starting the site
  ✓ Site started                            0 s
WANT
  sed -n '/Preparing this server/,/✓ Site started/p' "$c/said" | sed 's/[0-9]* s$/0 s/' | diff "$c/want" -
}
order_new() { # the answers are safe before anything that can fail
  new_case order-new
  : > "$c/no-docker"
  fresh && did 'prod.sh --env-only' 'apt-get install' ' pull ' ' up -d '
}
order_upgrade() { # the site runs with its old files as long as the download takes
  new_case order-upgrade
  installed_site 1.2.0
  echo 'caddy 443 x' >> "$c/containers"
  upgraded && did ' pull ' 'prod.sh --env-only' ' up -d ' 'caddy reload' &&
    grep -q 'YATO_TAG:-1.2.0' "$c/files-during-pull" && grep -q 'YATO_TAG:-1.2.3' "$c/opt/yato/compose.prod.yaml"
}
second_time() { # everything is there: only the settings are applied
  new_case second-time
  fresh && : > "$c/calls" && upgraded && ! grep -q ' pull \|apt-get' "$c/calls" && did ' up -d ' 'caddy reload'
}

strict_umask() { # as on hardened servers, and sudo keeps it
  new_case strict-umask
  ( umask 077; fresh ) || return 1
  modes=$(cd "$c" && stat -c '%a %n' opt opt/yato opt/yato/docker/yato.sh opt/yato/.env.production sysctl/99-yato.conf)
  printf '%s\n' '755 opt' '755 opt/yato' '755 opt/yato/docker/yato.sh' '600 opt/yato/.env.production' \
    '644 sysctl/99-yato.conf' > "$c/want"
  printf '%s\n' "$modes" | diff "$c/want" -
}

ok "steps: a new install, shows its steps and nothing else" only_steps
ok "steps: a server that hides new files, still lets everybody run yato" strict_umask
ok "steps: a new install, keeps the answers before it installs Docker" order_new
ok "steps: an upgrade, downloads while the old site runs" order_upgrade
ok "steps: the same version again, downloads nothing" second_time

# ------------------------------------------------------------------------------ kernel
kernel_written() {
  new_case kernel
  fresh && [ "$(cat "$c/sysctl/99-yato.conf")" = 'kernel.apparmor_restrict_unprivileged_userns = 0' ] &&
    did "sysctl -p $c/sysctl/99-yato.conf"
}
kernel_untouched() {
  for spec in "ubuntu 22.04 jammy" "debian 12 bookworm"; do
    # shellcheck disable=SC2086
    set -- $spec
    new_case "kernel-$1-$2"
    os_release "$c" "$1" "$2" "$3"
    fresh || return 1
    [ ! -e "$c/sysctl/99-yato.conf" ] || return 1
    ! grep -q '^sysctl' "$c/calls" || return 1
  done
}
kernel_not_active() { # somebody wrote the file by hand, and the server hasn't started again since
  new_case kernel-not-active
  running_site 1.2.3
  echo 'kernel.apparmor_restrict_unprivileged_userns = 0' > "$c/sysctl/99-yato.conf"
  upgraded && did "sysctl -p $c/sysctl/99-yato.conf" || return 1
  : > "$c/calls"
  upgraded && ! grep '^sysctl' "$c/calls"
}

ok "kernel: Ubuntu 24.04, writes the setting" kernel_written
ok "kernel: the setting is there but not active, activates it once" kernel_not_active
ok "kernel: Ubuntu 22.04 and Debian 12, write nothing" kernel_untouched

# ------------------------------------------------------------------------------ docker
docker_from_repo() {
  new_case docker-install
  : > "$c/no-docker"
  fresh && did 'dpkg --configure -a' \
    'apt-get install -y curl docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin' &&
    [ "$(cat "$c/apt/keyrings/docker.asc")" = fake-answer ] &&
    grep -qxF "deb [arch=amd64 signed-by=$c/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable" \
      "$c/apt/sources.list.d/docker.list"
}
source_there() { # somebody followed Docker's guide halfway: a second entry with another key is an error
  new_case source-there
  : > "$c/no-docker"
  mkdir -p "$c/apt/sources.list.d"
  printf 'Types: deb\nURIs: https://download.docker.com/linux/ubuntu\n' > "$c/apt/sources.list.d/docker.sources"
  fresh && did 'apt-get install' && [ ! -e "$c/apt/sources.list.d/docker.list" ]
}
compose_package() { # each system has it under another name
  for available in 'docker-compose-plugin docker-compose' 'docker-compose-v2 docker-compose' docker-compose; do
    new_case "compose-${available%% *}"
    : > "$c/no-compose"
    echo "$available" | tr ' ' '\n' > "$c/available"
    fresh && did "apt-get install -y curl ${available%% *}" && says "$c/said" '✓ Docker Compose installed' || return 1
  done
}
curl_missing() { # Debian has only wget
  new_case curl-missing
  looks_in=$(without curl)
  ln -sf "$fake/curl" "$tmp/few/curl/fake/wget"
  fresh && did 'apt-get install -y curl' ' pull ' && ! grep -q docker-ce "$c/calls" &&
    says "$c/said" 'This will: - install curl - download YATO' '✓ curl installed'
}
docker_broken() {
  new_case docker-broken
  : > "$c/docker-stopped"
  : > "$c/docker-broken"
  echo 'failed to start daemon: Devices cgroup is not mounted' > "$c/journal"
  quiet
}
docker_started() {
  new_case docker-started
  : > "$c/docker-stopped"
  fresh && did 'systemctl enable --now docker' ' pull ' && says "$c/said" '✓ Docker started'
}
apt_locked() {
  new_case apt-locked
  : > "$c/no-docker"
  echo 3 > "$c/apt-locked"
  fresh && [ "$(grep -c '^apt-get update' "$c/calls")" = 4 ] &&
    says "$c/said" "- Installing Docker - Waiting for the system's own updates - Installing Docker ✓ Docker installed"
}
apt_locked_live() {
  new_case apt-locked-live
  : > "$c/no-docker"
  echo 60 > "$c/apt-locked"
  owner_password dialog \
    "sh $installer --dir $c/opt --bundle $bundle --site-name Lab --access lan $owner" "$install_key" '\n' \
    "Waiting for the system's own updates" '' 'Docker installed' '' && ! final_screen | grep -q Waiting
}
broken_list() { # another program's package source has gone
  new_case broken-list
  : > "$c/no-docker"
  echo "E: The repository 'http://ppa.test/x noble Release' does not have a Release file." > "$c/apt-update-fails"
  fresh && did 'apt-get update' 'apt-get install'
}

ok "docker: missing, installs it and curl" docker_from_repo
ok "docker: its package source is there already, adds no second one" source_there
ok "docker: Compose missing, adds the package this system has" compose_package
ok "docker: only curl missing, adds it" curl_missing
ok "docker: stopped, starts it" docker_started
refused_with "docker: it can't start, shows its own reason" docker_broken "✗ Docker did not start" \
  "failed to start daemon: Devices cgroup is not mounted"
ok "docker: the system is updating itself, waits and says so" apt_locked
ok "docker: waiting, shows on the step's own line" apt_locked_live
ok "docker: another package source is broken, goes on" broken_list

# ---------------------------------------------------------------------------- download
progress_adds_up() { # two layers of 49.5 and 20 MB, reported again and again
  new_case progress
  cat > "$c/pull-json" <<'JSON'
{"id":"Image docker.io/library/debian:13","status":"Working","text":"Pulling"}
{"id":"b0a8c25fcc4a","parent_id":"Image docker.io/library/debian:13","status":"Working","text":"Pulling fs layer","details":"0B"}
{"id":"b0a8c25fcc4a","parent_id":"Image docker.io/library/debian:13","status":"Working","text":"Downloading","details":"1.049MB","current":1048576,"total":49503992,"percent":2}
{"id":"061e132f6062","parent_id":"Image docker.io/library/debian:13","status":"Working","text":"Downloading","details":"13.63MB","current":13631488,"total":20000000,"percent":68}
{"id":"b0a8c25fcc4a","parent_id":"Image docker.io/library/debian:13","status":"Working","text":"Downloading","details":"17.83MB","current":17825792,"total":49503992,"percent":36}
JSON
  part progress <<'PART'
start_up
show_progress < "$CASE/pull-json" > "$CASE/log-lines"
cat "$work/detail"; echo
cat >> "$CASE/pull-json" <<'JSON'
{"id":"b0a8c25fcc4a","parent_id":"Image docker.io/library/debian:13","status":"Done","text":"Download complete","details":"0B","percent":100}
{"id":"b0a8c25fcc4a","parent_id":"Image docker.io/library/debian:13","status":"Working","text":"Extracting","details":"1B","current":1}
{"id":"061e132f6062","parent_id":"Image docker.io/library/debian:13","status":"Done","text":"Pull complete","details":"0B","percent":100}
{"id":"b0a8c25fcc4a","parent_id":"Image docker.io/library/debian:13","status":"Done","text":"Pull complete","details":"0B","percent":100}
{"id":"Image docker.io/library/debian:13","status":"Done","text":"Pulled"}
JSON
show_progress < "$CASE/pull-json" > "$CASE/log-lines"
cat "$work/detail"; echo
PART
  part_plain progress > "$c/said" && printf '31 MB of about 1.1 GB\n70 MB of about 1.1 GB\n' | diff - "$c/said" &&
    grep -qx 'Image docker.io/library/debian:13: Pulled' "$c/log-lines" && ! grep -q Downloading "$c/log-lines"
}
no_progress() {
  new_case no-progress
  : > "$c/old-compose"
  fresh && did 'pull --quiet --policy missing' && ! grep -q -- '--progress' "$c/calls" && says "$c/said" '✓ YATO downloaded'
}
base_images() {
  new_case base-images
  installed_site 1.2.0
  upgraded && did 'pull --policy missing' 'pull postgres rabbitmq caddy' ' up -d '
}
base_images_fail() { # the ones that are here still work
  new_case base-images-fail
  installed_site 1.2.0
  echo 'toomanyrequests: You have reached your unauthenticated pull rate limit.' > "$c/base-fails"
  upgraded && grep -q toomanyrequests "$c/yato.log"
}
missing_secret() { # an older site can lack one that this version needs
  new_case missing-secret
  installed_site 1.2.0
  sed -i '/^PROXY_SECRET=/d' "$c/opt/yato/.env.production"
  upgraded && grep -q '^PROXY_SECRET=.' "$c/opt/yato/.env.production"
}

ok "download: progress, counts each layer once" progress_adds_up
ok "download: Compose without progress, shows the time" no_progress
ok "download: an upgrade, refreshes the database, queue and Caddy images" base_images
ok "download: those can't be refreshed, goes on" base_images_fail
ok "download: a site that lacks a new secret, still upgrades" missing_secret

# --------------------------------------------------------------------- ports and firewall
next_port() {
  new_case next-port
  echo '3000 grafana' > "$c/ports"
  fresh && [ "$(settings WEB_PORT) $(settings API_PORT)" = '3002 3001' ] &&
    grep -q 'reverse_proxy 127.0.0.1:3002' "$c/opt/yato/caddy/Caddyfile" && grep -q 'is up on port 3002\.' "$c/yato.log" || return 1
  new_case next-ports
  printf '3000 grafana\n3001 gitea\n3003 x\n' > "$c/ports"
  fresh && [ "$(settings WEB_PORT) $(settings API_PORT)" = '3002 3004' ]
}
no_port_lines() { # somebody took them out of the settings, and Compose has the usual ones by itself
  new_case no-port-lines
  installed_site 1.2.3
  rm "${c:?}/accounts"
  sed -i '/^\(WEB\|API\)_PORT=/d' "$c/opt/yato/.env.production"
  fresh && [ "$(settings WEB_PORT) $(settings API_PORT)" = ' ' ] || { settings WEB_PORT; settings API_PORT; return 1; }
}
same_port() { # another web server may lead there
  new_case same-port
  installed_site 1.2.0
  echo 'web 3000 x' >> "$c/containers"
  upgraded && [ "$(settings WEB_PORT)" = 3000 ]
}
firewall_open() {
  new_case firewall
  : > "$c/ufw-active"
  fresh && did 'ufw allow 80/tcp' 'ufw allow 443/tcp'
}
firewall_open_already() {
  firewall_open && : > "$c/calls" && upgraded && ! grep -q 'ufw allow' "$c/calls" && ! grep -q 'in the firewall' "$c/said"
}

ok "ports: 3000 taken on a new install, uses the next free one" next_port
ok "ports: the settings don't name them, stay the usual ones" no_port_lines
ok "ports: an installed site, keeps its own" same_port
ok "firewall: active ufw, opens 80 and 443" firewall_open
ok "firewall: both ports open already, leaves it alone" firewall_open_already

done_testing
