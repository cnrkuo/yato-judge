#!/bin/sh
# An install that is stopped or fails: what it says, and how it goes on.
set -eu
. "$(dirname "$0")/harness.sh"

owner='--owner-username mrchen --owner-email mrchen@school.edu'
owner_password() ( export YATO_OWNER_PASSWORD=s3cret-1; "$@" )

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
  owner_password upgraded && [ "$(settings SITE_NAME)" = Lab ] && said '✓ Site started, owner account made'
}
cut_off_apt() { # whoever asks why it took so long finds an answer
  new_case cut-off-apt
  : > "$c/no-docker"
  : > "$c/apt-hangs"
  owner_password dialog \
    "sh $installer --dir $c/opt --bundle $bundle --site-name Lab --access lan $owner; exit" "$install_key" '\n' \
    'Installing Docker' HANG-UP || true
  soon nobody_left && grep -F 'Unpacking docker-ce' "$c/yato.log"
}
nobody_left() { ! pgrep -f -- "--dir $c/opt" > /dev/null; }

ok "stopped: in each step, a second run continues" continue_after_each_step
ok "stopped: the connection drops, ends and cleans up like Ctrl-C" hang_up
ok "stopped: while it installs Docker, the log has what was done until then" cut_off_apt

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
  "The last lines of what happened:" "something nobody has thought of" "\`sudo cat " "/yato.log\` shows all of it. Run the same command again to continue." \
  "https://github.com/cnrkuo/yato-judge/issues"

done_testing
