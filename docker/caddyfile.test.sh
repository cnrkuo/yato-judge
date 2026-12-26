#!/bin/sh
# Renders each HTTPS mode's Caddyfile and validates it with the Caddy image,
# then starts Caddy the way the installer does.
#   sh docker/caddyfile.test.sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
test_project=yato-caddy-test-$$
cleanup() {
  remove_site
  rm -rf "$tmp"
}
trap cleanup EXIT
failed=0

pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; cat "$tmp/out"; failed=1; }
ok() { # ok <name> <command…>: the command succeeds
  name=$1; shift
  if "$@" > "$tmp/out" 2>&1; then pass "$name"; else fail "$name"; fi
}
refused() { # refused <name> <message> <command…>: fails, and says why
  name=$1 message=$2; shift 2
  if ! "$@" > "$tmp/out" 2>&1 && tr -s '\n ' ' ' < "$tmp/out" | grep -qF -- "$message"; then pass "$name"; else fail "$name"; fi
}

remove_site() {
  mine="label=com.docker.compose.project=$test_project"
  docker ps -aq --filter "$mine" | xargs -r docker rm -f > /dev/null
  docker volume ls -q --filter "$mine" | xargs -r docker volume rm > /dev/null
  docker network ls -q --filter "$mine" | xargs -r docker network rm > /dev/null
  docker rm -f "$test_project" > /dev/null 2>&1 || true
}

sh docker/release.sh installer 1.2.3 | sed '$d' > "$tmp/lib.sh"
printf 'WEB_PORT=3000\n' > "$tmp/env"
mkdir -p "$tmp/certs"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=judge.example.edu.tw' \
  -keyout "$tmp/certs/key.pem" -out "$tmp/certs/cert.pem" > /dev/null 2>&1

render() { # render <mode> <domain> <lan address> <acme ca> <eab kid> <cert> <key>
  (
    . "$tmp/lib.sh"
    work=$tmp env_file=$tmp/env
    open_settings
    tls_mode=$1 domain=$2 lan_addr=$3 acme_ca=$4 eab_kid=$5 cert=$6 key=$7
    render_caddyfile
  ) > "$tmp/Caddyfile"
}

validate() { # validate [docker run arguments…]: caddy validate reads stdin
  docker run --rm -i -e YATO_EAB_HMAC=test "$@" docker.io/library/caddy:2-alpine \
    caddy validate --config - --adapter caddyfile < "$tmp/Caddyfile"
}

auto_le() { render auto judge.example.edu.tw 192.168.10.5 '' '' '' '' && validate; }
auto_eab() {
  render auto judge.example.edu.tw 192.168.10.5 https://acme.test/directory kid1 '' '' &&
    validate
}
files() {
  render files judge.example.edu.tw 192.168.10.5 '' '' \
    "$tmp/certs/cert.pem" "$tmp/certs/key.pem" &&
    validate --security-opt label=disable -v "$tmp/certs:/certs:ro"
}
internal() { render internal '' 192.168.10.5 '' '' '' '' && validate; }

ok "caddyfile: auto with Let's Encrypt, validates" auto_le
ok "caddyfile: auto with an ACME authority and an EAB key, validates" auto_eab
ok "caddyfile: files, validates" files
ok "caddyfile: internal, validates" internal

# ------------------------------------------------------------- a running Caddy
# The files of a release, without the other services. Caddy gets the network
# of a container named $test_project instead of the machine's: no port here is used.
site=$tmp/site/yato
new_site() { # new_site <shell command>: runs beside Caddy, for as long as the site exists
  remove_site
  rm -rf "$tmp/site"
  mkdir "$tmp/site"
  tar -xzf "$tmp/dist/yato-v1.2.3.tar.gz" -C "$tmp/site"
  docker run -d --name "$test_project" docker.io/library/caddy:2-alpine sh -c "$1 sleep 300" > /dev/null
  sed -i "s|network_mode: host|network_mode: container:$test_project\n    security_opt: [label=disable]|" "$site/compose.prod.yaml"
  mv "$site/docker/prod.sh" "$site/docker/everything.sh"
  echo 'exec sh "$(dirname "$0")/everything.sh" --no-deps caddy' > "$site/docker/prod.sh"
  printf '%s=t\n' POSTGRES_PASSWORD RABBITMQ_PASSWORD SESSION_SECRET PROXY_SECRET JUDGE_TOKEN > "$site/.env.production"
  echo COMPOSE_PROFILES=caddy >> "$site/.env.production"
}

run_installer() ( # run_installer <name of the site> [rerun]: its last steps, from the Caddyfile on
  # Before the installer's own variables, or it would work on a site of this machine.
  export COMPOSE_PROJECT_NAME="$test_project"
  . "$tmp/lib.sh"
  [ "$project" = "$test_project" ] || exit 1
  set_look
  work=$tmp install_dir=$tmp/site env_file=$site/.env.production
  open_settings
  YATO_LOG=$tmp/log
  tls_mode=internal domain=$1
  render_caddyfile > "$site/caddy/Caddyfile"
  exec 4>> "$YATO_LOG" 5>&1
  start_site
)

caddy() { docker ps -aq --filter "label=com.docker.compose.project=$test_project"; }
serves() { # serves <name>: that site hands out the certificate the installer's last screen points at
  docker exec "$(caddy)" wget -qO- --header "Host: $1" http://127.0.0.1/yato-ca.crt | grep -q 'BEGIN CERTIFICATE'
}

ca_over_http() {
  new_site ''
  run_installer judge.example.edu.tw && serves judge.example.edu.tw
}

rerun_new_name() {
  new_site ''
  run_installer old.example.edu.tw && serves old.example.edu.tw || return 1
  run_installer new.example.edu.tw rerun && serves new.example.edu.tw
}

rerun_refused_name() {
  new_site ''
  run_installer judge.example.edu.tw || return 0
  run_installer judge.example.edu.tw:443443 rerun
}

port_taken() {
  new_site 'nc -lk -p 80 -e true &'
  run_installer judge.example.edu.tw
}

port_free_again() {
  new_site 'nc -lk -p 80 -e true &'
  run_installer judge.example.edu.tw
  # Docker doubles its pause before each restart: after the fifth it is three
  # seconds, so the second run finds Caddy down although nothing is in its way.
  for _ in $(seq 100); do
    [ "$(docker inspect -f '{{.RestartCount}}' "$(caddy)")" -lt 5 ] || break
    sleep 0.2
  done
  docker exec "$test_project" pkill nc
  run_installer judge.example.edu.tw rerun
}

sh docker/release.sh bundle 1.2.3 "$tmp/dist" > /dev/null
ok "caddy: its own authority, hands out the certificate over plain HTTP" ca_over_http
ok "caddy: the site gets another name, the running Caddy serves it" rerun_new_name
refused "caddy: it refuses the new name, the installer says so" "keeps serving the old ones" rerun_refused_name
refused "caddy: another program has port 80, the start fails" "is using port 80, which YATO needs" port_taken
ok "caddy: port 80 is free again, a second run starts the site" port_free_again

exit "$failed"
