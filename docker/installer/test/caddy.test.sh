#!/bin/sh
# Certificate files and their renewal.
set -eu
. "$(dirname "$0")/harness.sh"

# -------------------------------------------------------------------------- units
certificates_in "$tmp"
tls_pair() { # tls_pair <dir>: a certificate and key for this server's address
  mkdir -p "$1"
  cp "$tmp/address.crt" "$1/a.crt"
  cp "$tmp/address.key" "$1/a.key"
}

copied() { # copied [<name>]: both files, with the content of that pair and the right modes
  cmp "$c/opt/yato/caddy/certs/cert.pem" "$tmp/${1:-address}.crt" &&
    cmp "$c/opt/yato/caddy/certs/key.pem" "$tmp/${1:-address}.key" &&
    [ "$(stat -c %a "$c/opt/yato/caddy/certs/cert.pem")" = 644 ] &&
    [ "$(stat -c %a "$c/opt/yato/caddy/certs/key.pem")" = 600 ]
}

certbot_units() {
  new_case units-certbot
  mkdir -p "$c/letsencrypt/archive/x" "$c/letsencrypt/live/x"
  cp "$tmp/judge.crt" "$c/letsencrypt/archive/x/fullchain1.pem"
  cp "$tmp/judge.key" "$c/letsencrypt/archive/x/privkey1.pem"
  ln -s ../../archive/x/fullchain1.pem "$c/letsencrypt/live/x/fullchain.pem"
  ln -s ../../archive/x/privkey1.pem "$c/letsencrypt/live/x/privkey.pem"
  install --yes --site-name Test --access internet --domain judge.school.edu --tls files \
    --cert "$c/letsencrypt/live/x/fullchain.pem" --key "$c/letsencrypt/live/x/privkey.pem" &&
    copied judge &&
    ! grep -q '^YATO_CERT_DIR=' "$c/opt/yato/.env.production" &&
    grep -qF 'tls /certs/cert.pem /certs/key.pem' "$c/opt/yato/caddy/Caddyfile" &&
    # A renewal swaps the live/ symlinks and writes new archive/ files; a watch on a symlink
    # keeps following the old target, so the directories are watched instead.
    grep -qx "PathChanged=$c/letsencrypt/live/x" "$c/systemd/yato-tls-reload.path" &&
    grep -qx "PathChanged=$c/letsencrypt/archive/x" "$c/systemd/yato-tls-reload.path" &&
    ! grep -q "PathChanged=.*\.pem" "$c/systemd/yato-tls-reload.path" &&
    grep -qxF "ExecStartPre=/usr/bin/install -m 0644 \"$c/letsencrypt/live/x/fullchain.pem\" \"$c/opt/yato/caddy/certs/cert.pem\"" \
      "$c/systemd/yato-tls-reload.service" &&
    grep -qxF "ExecStartPre=/usr/bin/install -m 0600 \"$c/letsencrypt/live/x/privkey.pem\" \"$c/opt/yato/caddy/certs/key.pem\"" \
      "$c/systemd/yato-tls-reload.service"
}

odd_paths() { # as systemd reads them: words in quotes with \, ", $ and % escaped, but a folder to watch as it is, except for %
  new_case units-odd-paths
  odd='my certs 100%new $x "q" \z'
  tls_pair "$c/$odd"
  run_at "$c" --dir "$c/my site 100%new" --bundle "$bundle" --yes --site-name Test --access lan --tls files \
    --cert "$c/$odd/a.crt" --key "$c/$odd/a.key" || return 1
  cat > "$c/want" <<WANT
PathChanged=$c/my certs 100%%new \$x "q" \\z
ExecStartPre=/usr/bin/sleep 10
ExecStartPre=/usr/bin/install -m 0644 "$c/my certs 100%%new \$\$x \\"q\\" \\\\z/a.crt" "$c/my site 100%%new/yato/caddy/certs/cert.pem"
ExecStartPre=/usr/bin/install -m 0600 "$c/my certs 100%%new \$\$x \\"q\\" \\\\z/a.key" "$c/my site 100%%new/yato/caddy/certs/key.pem"
ExecStart=/usr/bin/docker compose -f "$c/my site 100%%new/yato/compose.prod.yaml" --env-file "$c/my site 100%%new/yato/.env.production" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --force
WANT
  grep -hE '^(PathChanged|Exec)' "$c/systemd/yato-tls-reload.path" "$c/systemd/yato-tls-reload.service" | diff "$c/want" -
}
hidden_target() { # the user who runs the installer can't look into that folder, but root can
  new_case units-hidden-target
  tls_pair "$c/acme"
  mkdir "$c/tls"
  ln -s ../acme/a.crt "$c/tls/a.crt"
  ln -s ../acme/a.key "$c/tls/a.key"
  install --yes --site-name Test --access lan --tls files --cert "$c/tls/a.crt" --key "$c/tls/a.key" &&
    grep -qx "PathChanged=$c/acme" "$c/systemd/yato-tls-reload.path" && did "sudo readlink -f $c/tls/a.crt"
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

dotted_units() { # an older version left the path as it was typed, and that folder may be gone
  new_case units-dotted
  tls_pair "$c/tls"
  running_site 1.2.0 YATO_TLS=files "YATO_CERT=$c/gone/../tls/a.crt" "YATO_KEY=$c/gone/../tls/a.key"
  upgraded && copied && [ "$(settings YATO_CERT) $(settings YATO_KEY)" = "$c/tls/a.crt $c/tls/a.key" ] &&
    [ "$(grep '^PathChanged=' "$c/systemd/yato-tls-reload.path")" = "PathChanged=$c/tls" ] &&
    ! grep -n '\.\./' "$c/systemd/yato-tls-reload.service"
}

split_dirs() {
  new_case units-split
  mkdir -p "$c/home/u" "$c/etc/k"
  cp "$tmp/address.crt" "$c/home/u/cert.pem"
  cp "$tmp/address.key" "$c/etc/k/key.pem"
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

run_service() ( # what the service runs, as systemd does it: one after another, until one fails
  export CALLS="$c/calls" CASE="$c" PATH="$c/slow:$fake:$PATH"
  sed -n 's|^ExecStart\(Pre\)\{0,1\}=/usr/bin/||p' "$c/systemd/yato-tls-reload.service" > "$c/commands"
  while IFS= read -r line; do sh -c "$line" < /dev/null || return 1; done < "$c/commands"
)

one_after_another() { # the certificate came and started the service; the key is still on its way
  new_case units-one-after-another
  tls_pair "$c/srv/tls"
  install --yes --site-name Test --access lan --tls files \
    --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" || return 1
  mkdir "$c/slow"
  printf '#!/bin/sh\necho "$1" > "%s"\ncp "%s" "%s"\n' "$c/waited" "$tmp/judge.key" "$c/srv/tls/a.key" > "$c/slow/sleep"
  chmod +x "$c/slow/sleep"
  cp "$tmp/judge.crt" "$c/srv/tls/a.crt"
  run_service && copied judge &&
    # After five starts within ten seconds, systemd would stop looking at the files for good.
    [ "$(cat "$c/waited")" -gt 2 ]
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
ok "units: paths with spaces and signs, are written the way systemd reads them" odd_paths
ok "units: a link into a folder only root can read, that folder is watched too" hidden_target
ok "units: plain files, copy them out of their directory" plain_units
ok "units: relative certificate paths, are made absolute" relative_units
ok "units: a path with .. from an older version, is written without" dotted_units
ok "units: unrelated directories, never get a host mount" split_dirs
ok "units: the reload is forced" forced_reload
ok "units: files that arrive one after another, are taken together" one_after_another
ok "units: enabled with systemctl" enabled_units
ok "units: leaving files mode, removes them" leaving_files
ok "units: re-running clears a leftover certificate directory" upgrading_clears_cert_dir

done_testing
