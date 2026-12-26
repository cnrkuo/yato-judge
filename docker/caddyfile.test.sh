#!/bin/sh
# Renders each HTTPS mode's Caddyfile and checks it with the Caddy image, then
# starts Caddy the way the installer does. The cases run side by side.
#   sh docker/caddyfile.test.sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
family=yato-caddy-test-$$
cases=0
image=docker.io/library/caddy:2-alpine

cleanup() {
  while [ "$cases" -gt 0 ]; do
    remove_site "$family-$cases"
    cases=$((cases - 1))
  done
  rm -rf "$tmp"
}
remove_site() { # remove_site <project>
  mine="label=com.docker.compose.project=$1"
  docker ps -aq --filter "$mine" | xargs -r docker rm -f > /dev/null
  docker volume ls -q --filter "$mine" | xargs -r docker volume rm > /dev/null
  docker network ls -q --filter "$mine" | xargs -r docker network rm > /dev/null
  docker rm -f "$1" > /dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP

# Every case gets a folder ($t) and a Compose project of its own.
ok() { # ok <name> <function>: it succeeds
  cases=$((cases + 1))
  (
    t=$tmp/$cases test_project=$family-$cases
    mkdir "$t"
    if "$2" > "$t/out" 2>&1; then echo "ok   $1"; else echo "FAIL $1"; cat "$t/out"; : > "$tmp/failed"; fi
  ) > "$tmp/said-$cases" &
}
refused() { # refused <name> <message> <function>: it fails, and says why
  wanted=$2 fails=$3
  ok "$1" says_why
}
says_why() {
  if "$fails" > "$t/said" 2>&1; then cat "$t/said"; echo 'It did not fail.'; return 1; fi
  cat "$t/said"
  tr -s '\n ' ' ' < "$t/said" | grep -qF -- "$wanted"
}

sh docker/release.sh bundle 1.2.3 "$tmp/dist" > /dev/null
sed '$d' "$tmp/dist/install.sh" > "$tmp/lib.sh"
mkdir -p "$tmp/certs"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=judge.example.edu.tw' \
  -keyout "$tmp/certs/key.pem" -out "$tmp/certs/cert.pem" > /dev/null 2>&1

# ------------------------------------------------------------------- the file alone
render() { # render <mode> <domain> <lan address> <acme ca> <eab kid> [<settings line>]
  printf 'WEB_PORT=3000\n%s\n' "${6:-}" > "$t/env"
  (
    . "$tmp/lib.sh"
    work=$t env_file=$t/env
    open_settings
    tls_mode=$1 domain=$2 lan_addr=$3 acme_ca=$4 eab_kid=$5
    render_caddyfile
  ) > "$t/Caddyfile"
}
caddy_says() { # caddy_says <caddy command> [<docker run arguments…>]
  command=$1; shift
  docker run --rm -i -e YATO_EAB_HMAC=test "$@" "$image" caddy "$command" --config - --adapter caddyfile < "$t/Caddyfile"
}

auto_le() { render auto judge.example.edu.tw 192.168.10.5 '' '' && caddy_says validate; }
auto_eab() { render auto judge.example.edu.tw 192.168.10.5 https://acme.test/directory kid1 && caddy_says validate; }
files() {
  render files judge.example.edu.tw 192.168.10.5 '' '' &&
    caddy_says validate --security-opt label=disable -v "$tmp/certs:/certs:ro"
}
internal() { render internal '' 192.168.10.5 '' '' && caddy_says validate; }
upload_limit() { # in bytes, the same as in the web app and the API
  render internal '' 192.168.10.5 '' '' && caddy_says adapt | grep -q '"max_size":268435456[,}]'
}
upload_limit_raised() {
  render internal '' 192.168.10.5 '' '' MAX_UPLOAD_MB=512 && caddy_says adapt | grep -q '"max_size":536870912[,}]'
}

ok "caddyfile: auto with Let's Encrypt, validates" auto_le
ok "caddyfile: auto with an ACME authority and an EAB key, validates" auto_eab
ok "caddyfile: files, validates" files
ok "caddyfile: internal, validates" internal
ok "caddyfile: takes uploads of 256 MiB, as the site does" upload_limit
ok "caddyfile: MAX_UPLOAD_MB raised in the settings, takes more too" upload_limit_raised

# ----------------------------------------------------------------- a running Caddy
# The files of a release, without the other services. Caddy gets the network of a
# container named like the project instead of the machine's: no port here is used.
new_site() { # new_site [<shell command>]: runs beside Caddy, for as long as the site exists
  site=$t/site/yato
  mkdir "$t/site"
  tar -xzf "$tmp/dist/yato-v1.2.3.tar.gz" -C "$t/site"
  docker run -d --name "$test_project" "$image" sh -c "${1:-} sleep 300" > /dev/null
  sed -i "s|network_mode: host|network_mode: container:$test_project\n    security_opt: [label=disable]|" "$site/compose.prod.yaml"
  mv "$site/docker/prod.sh" "$site/docker/everything.sh"
  echo 'exec sh "$(dirname "$0")/everything.sh" --no-deps caddy' > "$site/docker/prod.sh"
  printf '%s=t\n' POSTGRES_PASSWORD RABBITMQ_PASSWORD SESSION_SECRET PROXY_SECRET JUDGE_TOKEN > "$site/.env.production"
  echo COMPOSE_PROFILES=caddy >> "$site/.env.production"
}

# The installer's last steps, from the Caddyfile on, in a process of their own: a
# shell ignores `set -e` in whatever a test calls inside an `if`.
cat > "$tmp/last-steps.sh" <<'PART'
[ "$project" = "$COMPOSE_PROJECT_NAME" ] || exit 1
set_look
work=$t/work install_dir=$t/site env_file=$t/site/yato/.env.production YATO_LOG=$t/log accounts=yes tls_mode=internal
mkdir -p "$work"
open_settings
case $1 in *[!0-9.]*) domain=$1 ;; *) lan_addr=$1 ;; esac
render_caddyfile > "$t/site/yato/caddy/Caddyfile"
exec 4>> "$YATO_LOG" 5>&1
start_site
PART
run_installer() { # run_installer <name or address of the site>
  # Without a project of its own it would work on a site of this machine.
  t=$t COMPOSE_PROJECT_NAME=${test_project:?} sh -c '. "$1"; shift; . "$0"' "$tmp/last-steps.sh" "$tmp/lib.sh" "$1"
}

caddy() { docker ps -aq --filter "label=com.docker.compose.project=$test_project"; }
visit() { # visit <url> [<curl arguments…>]: like a browser that reaches this Caddy under any name
  url=$1; shift
  reach=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$test_project")
  curl -sS --max-time 10 --connect-to "::$reach:" "$@" "$url"
}
serves() { # serves <name>: that site hands out the certificate of its own authority
  visit "http://$1/yato-ca.crt" -fo "$t/ca.crt" && openssl x509 -in "$t/ca.crt" -noout -checkend 280000000
}

ca_over_http() {
  new_site
  run_installer judge.example.edu.tw && serves judge.example.edu.tw
}
trust_page_over_http() {
  new_site
  run_installer 192.168.10.5 || return 1
  visit http://192.168.10.5/trust -o "$t/page" -w '%{http_code} %{content_type}\n' | grep -qx '200 text/html; charset=utf-8' &&
    grep -qF 'curl.exe -sSfo C:\Windows\Temp\yato-ca.crt http://192.168.10.5/yato-ca.crt; certutil -addstore -f Root C:\Windows\Temp\yato-ca.crt<' "$t/page" &&
    visit http://192.168.10.5/problems?page=2 -o /dev/null -w '%{http_code} %{redirect_url}\n' | grep -qx '301 https://192.168.10.5/problems?page=2'
}
trusted_already() { # browsers then ask over HTTPS by themselves
  new_site
  run_installer 192.168.10.5 && serves 192.168.10.5 || return 1
  visit https://192.168.10.5/trust --cacert "$t/ca.crt" -o /dev/null -w '%{http_code} %{redirect_url}\n' | grep -qx '302 https://192.168.10.5/' &&
    visit https://192.168.10.5/yato-ca.crt --cacert "$t/ca.crt" -f | cmp - "$t/ca.crt"
}
other_address() { # a browser doesn't say which address it means, and Caddy only sees its own
  new_site
  run_installer 203.0.113.9 && serves 203.0.113.9 &&
    visit https://203.0.113.9/ --cacert "$t/ca.crt" -o /dev/null -w '%{http_code}\n' | grep -qx 502
}
rerun_new_name() {
  new_site
  run_installer old.example.edu.tw && serves old.example.edu.tw || return 1
  run_installer new.example.edu.tw && serves new.example.edu.tw
}
rerun_refused_name() {
  new_site
  run_installer judge.example.edu.tw || return 0
  run_installer judge.example.edu.tw:443443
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
  run_installer judge.example.edu.tw
}

ok "caddy: its own authority, hands out the certificate over plain HTTP" ca_over_http
ok "caddy: a lab computer, gets the page with the line for Windows over plain HTTP" trust_page_over_http
ok "caddy: a computer that trusts the site already, goes from that page to the site" trusted_already
ok "caddy: an address this server doesn't have itself, gets its certificate" other_address
ok "caddy: the site gets another name, the running Caddy serves it" rerun_new_name
refused "caddy: it refuses the new name, the installer says so" "keeps serving the old ones" rerun_refused_name
refused "caddy: another program has port 80, the start fails" "is using port 80, which YATO needs" port_taken
ok "caddy: port 80 is free again, a second run starts the site" port_free_again

wait
number=0
while [ "$number" -lt "$cases" ]; do
  number=$((number + 1))
  cat "$tmp/said-$number"
done
[ ! -e "$tmp/failed" ]
