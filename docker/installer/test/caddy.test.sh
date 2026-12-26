#!/bin/sh
# Certificate files and their renewal.
set -eu
. "$(dirname "$0")/harness.sh"

# -------------------------------------------------------------------------- units
tls_pair() { # tls_pair <dir>: a certificate and key with different content
  mkdir -p "$1"
  printf 'certificate\n' > "$1/a.crt"
  printf 'private key\n' > "$1/a.key"
}

copied() { # copied <case dir>: the two files, with the certificate's content and modes
  [ "$(cat "$c/opt/yato/caddy/certs/cert.pem")" = certificate ] &&
    [ "$(cat "$c/opt/yato/caddy/certs/key.pem")" = 'private key' ] &&
    [ "$(stat -c %a "$c/opt/yato/caddy/certs/cert.pem")" = 644 ] &&
    [ "$(stat -c %a "$c/opt/yato/caddy/certs/key.pem")" = 600 ]
}

certbot_units() {
  new_case units-certbot
  mkdir -p "$c/letsencrypt/archive/x" "$c/letsencrypt/live/x"
  printf 'certificate\n' > "$c/letsencrypt/archive/x/fullchain1.pem"
  printf 'private key\n' > "$c/letsencrypt/archive/x/privkey1.pem"
  ln -s ../../archive/x/fullchain1.pem "$c/letsencrypt/live/x/fullchain.pem"
  ln -s ../../archive/x/privkey1.pem "$c/letsencrypt/live/x/privkey.pem"
  install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls files \
    --cert "$c/letsencrypt/live/x/fullchain.pem" --key "$c/letsencrypt/live/x/privkey.pem" &&
    copied &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production" &&
    grep -qF 'tls /certs/cert.pem /certs/key.pem' "$c/opt/yato/caddy/Caddyfile" &&
    # A renewal swaps the live/ symlinks and writes new archive/ files; a watch on a symlink
    # keeps following the old target, so the directories are watched instead.
    grep -qx "PathChanged=$c/letsencrypt/live/x" "$c/systemd/yato-tls-reload.path" &&
    grep -qx "PathChanged=$c/letsencrypt/archive/x" "$c/systemd/yato-tls-reload.path" &&
    ! grep -q "PathChanged=.*\.pem" "$c/systemd/yato-tls-reload.path" &&
    grep -qxF "ExecStartPre=/usr/bin/install -m 0644 \"$c/letsencrypt/live/x/fullchain.pem\" $c/opt/yato/caddy/certs/cert.pem" \
      "$c/systemd/yato-tls-reload.service" &&
    grep -qxF "ExecStartPre=/usr/bin/install -m 0600 \"$c/letsencrypt/live/x/privkey.pem\" $c/opt/yato/caddy/certs/key.pem" \
      "$c/systemd/yato-tls-reload.service"
}

plain_units() {
  new_case units-plain
  tls_pair "$c/srv/tls"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" &&
    copied &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production" &&
    [ "$(grep -c '^PathChanged=' "$c/systemd/yato-tls-reload.path")" = 1 ] &&
    grep -qx "PathChanged=$c/srv/tls" "$c/systemd/yato-tls-reload.path"
}

relative_units() {
  new_case units-relative
  tls_pair "$c/tls"
  ( cd "$c/tls" && install --yes --site-name Test --access lan --tls files --cert a.crt --key ./a.key ) &
  pid=$!
  ( sleep 20; kill "$pid" 2> /dev/null ) &
  dog=$!
  wait "$pid" && st=0 || st=1
  kill "$dog" 2> /dev/null
  [ "$st" = 0 ] &&
    copied &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production" &&
    grep -qx "YATO_CERT=\"$c/tls/a.crt\"" "$c/opt/yato/.env.production" &&
    grep -qx "YATO_KEY=\"$c/tls/a.key\"" "$c/opt/yato/.env.production"
}

split_dirs() {
  new_case units-split
  mkdir -p "$c/home/u" "$c/etc/k"
  printf 'certificate\n' > "$c/home/u/cert.pem"
  printf 'private key\n' > "$c/etc/k/key.pem"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/home/u/cert.pem" --key "$c/etc/k/key.pem" &&
    copied &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production" &&
    grep -qF 'tls /certs/cert.pem /certs/key.pem' "$c/opt/yato/caddy/Caddyfile" &&
    grep -qF './caddy/certs:/certs:ro' compose.prod.yaml &&
    ! grep -q 'YATO_CERT_DIR\|no-certs' compose.prod.yaml
}

forced_reload() {
  new_case units-force
  tls_pair "$c/srv/tls"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" &&
    grep -q '^ExecStart=.*caddy reload --config /etc/caddy/Caddyfile --force$' \
      "$c/systemd/yato-tls-reload.service"
}

enabled_units() {
  new_case units-enable
  tls_pair "$c/srv/tls"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" &&
    grep -q 'systemctl daemon-reload' "$c/calls" &&
    grep -q 'systemctl enable --now yato-tls-reload.path' "$c/calls"
}

leaving_files() {
  new_case units-leave
  tls_pair "$c/srv/tls"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" || return 1
  : > "$c/calls"
  install --yes --site-name Test --access lan --tls internal &&
    [ ! -e "$c/opt/yato/caddy/certs/cert.pem" ] &&
    [ ! -e "$c/opt/yato/caddy/certs/key.pem" ] &&
    [ ! -e "$c/systemd/yato-tls-reload.path" ] &&
    [ ! -e "$c/systemd/yato-tls-reload.service" ] &&
    grep -q 'systemctl disable --now yato-tls-reload.path' "$c/calls"
}

upgrading_clears_cert_dir() {
  new_case units-upgrade-cert-dir
  quiet || return 1
  printf 'YATO_CERT_DIR="/etc/letsencrypt"\n' >> "$c/opt/yato/.env.production"
  install --yes --site-name Test --access lan --tls internal &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production"
}

ok "units: certbot paths, copy the files and watch their directories" certbot_units
ok "units: plain files, copy them out of their directory" plain_units
ok "units: relative certificate paths, are made absolute" relative_units
ok "units: unrelated directories, never get a host mount" split_dirs
ok "units: the reload is forced" forced_reload
ok "units: enabled with systemctl" enabled_units
ok "units: leaving files mode, removes them" leaving_files
ok "units: re-running clears a leftover certificate directory" upgrading_clears_cert_dir

exit "$failed"
