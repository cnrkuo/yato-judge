#!/bin/sh
# What the installer does to the server, step by step.
set -eu
. "$(dirname "$0")/harness.sh"

did() { # did <command…>: these commands ran, in this order
  after_line=0
  for wanted in "$@"; do
    found_line=$(tail -n "+$((after_line + 1))" "$c/calls" | grep -nF -m 1 -- "$wanted" | cut -d : -f 1)
    [ -n "$found_line" ] || { echo "didn't run, or too early: $wanted"; grep -v '^sudo\|^ip \|^docker ps' "$c/calls"; return 1; }
    after_line=$((after_line + found_line))
  done
}
upgraded() { install --yes > "$c/said" 2>&1 || { cat "$c/said"; return 1; }; }
fresh() { quiet > "$c/said" 2>&1 || { cat "$c/said"; return 1; }; }
settings() { sed -n "s/^$1=//p" "$c/opt/yato/.env.production" | tr -d '"'; } # settings <key>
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

ok "steps: a new install, shows its steps and nothing else" only_steps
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

ok "kernel: Ubuntu 24.04, writes the setting" kernel_written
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
    grep -q 'reverse_proxy 127.0.0.1:3002' "$c/opt/yato/caddy/Caddyfile" || return 1
  new_case next-ports
  printf '3000 grafana\n3001 gitea\n3003 x\n' > "$c/ports"
  fresh && [ "$(settings WEB_PORT) $(settings API_PORT)" = '3002 3004' ]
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
ok "ports: an installed site, keeps its own" same_port
ok "firewall: active ufw, opens 80 and 443" firewall_open
ok "firewall: both ports open already, leaves it alone" firewall_open_already

# ----------------------------------------------------------------------- stopped halfway
continue_after_each_step() {
  for stops_at in apt-fails pull-fails up-fails; do
    new_case "continue-$stops_at"
    : > "$c/no-docker"
    echo 'it broke' > "$c/$stops_at"
    if install --yes --site-name Lab --access lan > "$c/said" 2>&1; then echo "went past $stops_at"; return 1; fi
    rm "${c:?}/${stops_at:?}"
    : > "$c/calls"
    upgraded && did ' up -d ' && [ "$(settings SITE_NAME) $(settings YATO_ACCESS)" = 'Lab lan' ] ||
      { echo "didn't continue after $stops_at"; return 1; }
  done
}
hang_up() { # the connection to the server drops during the download
  new_case hang-up
  : > "$c/pull-hangs"
  mkdir "$c/tmp"
  TMPDIR=$c/tmp
  export TMPDIR
  # Below a shell, as over SSH: when that one ends, everything it runs is told.
  owner_password dialog \
    "sh $installer --dir $c/opt --bundle $bundle --site-name Lab --access lan $owner; exit" "$install_key" '\n' \
    'Downloading YATO' HANG-UP || true
  unset TMPDIR
  showed 'Downloading YATO' || return 1
  soon nobody_left && [ -z "$(ls "$c/tmp")" ] || return 1
  rm "${c:?}/pull-hangs"
  upgraded && [ "$(settings SITE_NAME)" = Lab ]
}
nobody_left() { ! pgrep -f -- "--dir $c/opt" > /dev/null; }

ok "stopped: in each step, a second run continues" continue_after_each_step
ok "stopped: the connection drops, ends and cleans up like Ctrl-C" hang_up

# --------------------------------------------------------------------- why a step failed
fails_with() { # fails_with <case> <fixture>: what the program said comes on standard input
  new_case "cause-$1"
  cat > "$c/$2"
}
no_answer() {
  fails_with no-answer pull-fails <<'SAID'
{"id":"Image ghcr.io/cnrkuo/yato-judge/api:1.2.3","status":"Error","text":"Error","details":"failed to resolve reference \"ghcr.io/cnrkuo/yato-judge/api:1.2.3\": failed to do request: Head \"https://ghcr.io/v2/cnrkuo/yato-judge/api/manifests/1.2.3\": dial tcp 140.82.114.34:443: i/o timeout"}
{"error":true,"message":"Error response from daemon: failed to resolve reference \"ghcr.io/cnrkuo/yato-judge/api:1.2.3\": failed to do request: Head \"https://ghcr.io/v2/cnrkuo/yato-judge/api/manifests/1.2.3\": dial tcp 140.82.114.34:443: i/o timeout"}
SAID
  quiet
}
no_answer_hub() {
  fails_with no-answer-hub pull-fails <<'SAID'
{"error":true,"message":"Error response from daemon: failed to do request: Head \"https://registry-1.docker.io/v2/library/postgres/manifests/18-alpine\": dial tcp: lookup registry-1.docker.io on 127.0.0.53:53: no such host"}
SAID
  quiet
}
no_answer_apt() {
  fails_with no-answer-apt apt-fails <<'SAID'
E: Failed to fetch https://download.docker.com/linux/ubuntu/dists/noble/pool/stable/amd64/docker-ce_29.1.3.deb  Could not connect to download.docker.com:443 (108.138.7.36), connection timed out
SAID
  : > "$c/no-docker"
  quiet
}
no_answer_first() { # the address of the server that is meant, not the last one in the log
  fails_with no-answer-first apt-fails <<'SAID'
Err:1 https://download.docker.com/linux/ubuntu noble InRelease
  Temporary failure resolving 'download.docker.com'
W: Failed to fetch https://download.docker.com/linux/ubuntu/dists/noble/InRelease  Temporary failure resolving 'download.docker.com'
Get:2 http://archive.ubuntu.com/ubuntu noble-updates/main amd64 Packages [1,234 kB]
E: Package 'docker-ce' has no installation candidate
SAID
  : > "$c/no-docker"
  quiet
}
hub_limit() {
  fails_with hub-limit pull-fails <<'SAID'
{"error":true,"message":"Error response from daemon: error from registry: You have reached your unauthenticated pull rate limit. https://www.docker.com/increase-rate-limit\ntoomanyrequests: You have reached your unauthenticated pull rate limit."}
SAID
  quiet
}
disk_full() { # an install that was stopped halfway, with 3.2 GB free
  fails_with disk-full pull-fails <<'SAID'
{"error":true,"message":"failed to register layer: write /usr/lib/gcc/x86_64-linux-gnu/14/cc1plus: no space left on device"}
SAID
  installed_site 1.2.3
  rm "${c:?}/volumes"
  echo 3125000 > "$c/free"
  install --yes
}
port_taken_meanwhile() {
  fails_with port-443 up-fails <<'SAID'
 Container yato-caddy-1 Started
container yato-caddy-1 exited (1)
SAID
  echo '443 apache2' > "$c/ports-later"
  echo 'Restarting (1) 3 seconds ago' > "$c/status-caddy"
  echo 'Error: loading initial config: loading new config: http app module: start: listening on :443: listen tcp :443: bind: address already in use' > "$c/log-caddy"
  quiet
}
web_port_taken_meanwhile() {
  fails_with port-3000 up-fails <<'SAID'
Error response from daemon: failed to set up container networking: driver failed programming external connectivity on endpoint yato-web-1 (4b01482f): failed to bind host port 127.0.0.1:3000/tcp: address already in use
SAID
  echo '3000 grafana' > "$c/ports-later"
  quiet
}
judge_ill() {
  fails_with judge-ill up-fails <<'SAID'
container yato-judge-1 is unhealthy
SAID
  echo 'Up 2 minutes (unhealthy)' > "$c/status-judge"
  echo '2026-12-26T06:00:00Z [FATAL] sandbox self-test failed: jail could not start: unshare: Operation not permitted' > "$c/log-judge"
  quiet
}
own_updates() { # an hour of them
  new_case own-updates
  : > "$c/no-docker"
  echo 1000 > "$c/apt-locked"
  quiet
}
port_unknown() {
  fails_with port-unknown up-fails <<'SAID'
bind: address already in use
SAID
  quiet
}
something_else() {
  fails_with something-else up-fails <<'SAID'
something nobody has thought of
SAID
  quiet
}

refused_with "cause: ghcr.io doesn't answer, names it" no_answer "✗ YATO was not downloaded" \
  "ghcr.io did not answer. Check this server's internet connection, then run the same command again. It continues where it stopped."
refused_with "cause: Docker Hub doesn't answer, by the name people know" no_answer_hub "Docker Hub did not answer."
refused_with "cause: a package server doesn't answer, names it" no_answer_apt "✗ Docker was not installed" \
  "download.docker.com did not answer."
refused_with "cause: one of several servers doesn't answer, names that one" no_answer_first \
  "download.docker.com did not answer."
refused_with "cause: Docker Hub's limit, says when to go on" hub_limit \
  "Docker Hub limits downloads per network, and this network has used them up. Run the same command again in a few hours."
refused_with "cause: the disk is full, says how much is missing" disk_full \
  "The disk is full. Free 3 GB, then run the same command again."
refused_with "cause: port 443 was taken meanwhile, names the program" port_taken_meanwhile "✗ The site did not start" \
  "apache2 is using port 443, which YATO needs. Turn it off, then run the same command again."
refused_with "cause: port 3000 was taken meanwhile, names the program" web_port_taken_meanwhile \
  "grafana is using port 3000, which YATO needs."
refused_with "cause: a port without its number, shows the end of the log" port_unknown \
  "The last lines of what happened: bind: address already in use"
refused_with "cause: the system's own updates take too long, says to come back" own_updates \
  "✗ Docker was not installed" "The system has been installing its own updates for ten minutes." \
  "Run the same command again when it is done."
refused_with "cause: the judge can't work, gives its reason and the guide" judge_ill \
  "The judge did not start: sandbox self-test failed: jail could not start: unshare: Operation not permitted" \
  "https://github.com/cnrkuo/yato-judge/blob/v1.2.3/docs/diving-deeper/operating.md#the-judge-does-not-start"
refused_with "cause: anything else, shows the end of the log and where to report it" something_else \
  "The last lines of what happened:" "something nobody has thought of" "yato.log" \
  "https://github.com/cnrkuo/yato-judge/issues"

exit "$failed"
