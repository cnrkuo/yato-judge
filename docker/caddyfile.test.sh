#!/bin/sh
# Renders each HTTPS mode's Caddyfile and validates it with the Caddy image.
#   sh docker/caddyfile.test.sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
failed=0

pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; cat "$tmp/out"; failed=1; }
ok() { # ok <name> <command…>: the command succeeds
  name=$1; shift
  if "$@" > "$tmp/out" 2>&1; then pass "$name"; else fail "$name"; fi
}

sed '$d' docker/install.sh > "$tmp/lib.sh"
printf 'WEB_PORT=3000\n' > "$tmp/env"
mkdir -p "$tmp/tls"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=judge.example.edu.tw' \
  -keyout "$tmp/tls/privkey.pem" -out "$tmp/tls/fullchain.pem" > /dev/null 2>&1

render() { # render <mode> <domain> <lan address> <acme ca> <eab kid> <cert> <key>
  (
    . "$tmp/lib.sh"
    sudo=
    env_file=$tmp/env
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
    "$tmp/tls/fullchain.pem" "$tmp/tls/privkey.pem" &&
    validate --security-opt label=disable -v "$tmp/tls:$tmp/tls:ro"
}
internal() { render internal '' 192.168.10.5 '' '' '' '' && validate; }

ok "caddyfile: auto with Let's Encrypt, validates" auto_le
ok "caddyfile: auto with an ACME authority and an EAB key, validates" auto_eab
ok "caddyfile: files, validates" files
ok "caddyfile: internal, validates" internal

exit "$failed"
