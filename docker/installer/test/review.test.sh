#!/bin/sh
# Running it again.
set -eu
. "$(dirname "$0")/harness.sh"

# ------------------------------------------------------------------------- re-runs
first_internet() {
  install --yes --site-name Test --access internet --domain a.example --tls auto
}

rerun_asks_nothing() {
  new_case rerun-asks-nothing
  first_internet || return 1
  dialog "sh $installer --dir $c/opt --bundle $bundle" 'then press Enter here' '\n' &&
    ! grep -q 'Site name\|Domain name\|Choose' "$c/screen" && grep -qx 'YATO_DOMAIN="a.example"' "$c/opt/yato/.env.production"
}

rerun_backup() {
  new_case rerun-backup
  first_internet || return 1
  : > "$c/log"
  install --yes >> "$c/log" 2>&1 || return 1
  backup=$(grep -n 'Back up the database' "$c/log" | head -n 1 | cut -d: -f1)
  up=$(grep -n ' up -d ' "$c/log" | head -n 1 | cut -d: -f1)
  [ -n "$backup" ] && [ -n "$up" ] && [ "$backup" -lt "$up" ]
}

rerun_proxy_removes_caddy() {
  new_case rerun-proxy
  quiet || return 1
  : > "$c/calls"
  install --yes --site-name Test --access lan --tls proxy --proxy-address 10.0.0.2 &&
    grep -q 'rm -sf caddy' "$c/calls"
}

rerun_proxy_leaves_caddy() {
  new_case rerun-proxy-reload
  proxied() { install --yes --site-name Test --access lan --tls proxy --proxy-address 10.0.0.2; }
  proxied && : > "$c/calls" && proxied && ! grep -q 'caddy reload' "$c/calls"
}

rerun_stops_at_backup() {
  new_case rerun-stop
  quiet || return 1
  echo 'the old version' > "$c/opt/yato/compose.prod.yaml"
  : > "$c/calls"
  # The terminal ends without an Enter. Only the backup question reads it.
  if on_terminal '' --site-name New --access lan --lan-address 192.168.10.5 --domain 192.168.10.5 \
    --tls internal; then return 1; fi
  [ "$(cat "$c/opt/yato/compose.prod.yaml")" = 'the old version' ] &&
    grep -qx 'SITE_NAME="Test"' "$c/opt/yato/.env.production" &&
    ! grep -q ' up -d ' "$c/calls"
}

rerun_backup_command() {
  new_case rerun-backup-command
  quiet || return 1
  out=$(quiet 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF "sudo docker compose -f $c/opt/yato/compose.prod.yaml \
--env-file $c/opt/yato/.env.production exec -T postgres pg_dump"
}

rerun_backup_private() {
  new_case rerun-backup-private
  quiet || return 1
  cmd=$(quiet 2>&1 | grep pg_dump) || return 1
  (umask 022; cd "$c" && run_with "$c" /nonexistent sh -c "$cmd") && [ "$(stat -c %a "$c/yato.dump")" = 600 ]
}

eab_site() { # eab_site: an installed site whose certificate authority needs an EAB key
  (
    export YATO_EAB_HMAC=s3cret
    install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls auto \
      --acme-ca https://acme.test/directory --eab-kid kid1
  )
}
eab_kept() { grep -qx 'YATO_EAB_HMAC="s3cret"' "$c/opt/yato/.env.production"; }

rerun_eab_unattended() {
  new_case rerun-eab-yes
  eab_site && install --yes && eab_kept
}

rerun_eab_enter() {
  new_case rerun-eab-enter
  eab_site || return 1
  printf '\n' > "$c/tty"
  # Asked again and again, it would read that same empty line forever.
  run_with "$c" "$c/tty" timeout 15 sh "$installer" --dir "$c/opt" --bundle "$bundle" && eab_kept
}

rerun_eab_other_key() {
  new_case rerun-eab-other
  eab_site && install --yes --eab-kid kid2
}

start_fails() {
  new_case start-fails
  : > "$c/unhealthy"
  quiet
}

ok "rerun: earlier answers, are not asked for again" rerun_asks_nothing
ok "rerun: reminds to back up before upgrading" rerun_backup
ok "rerun: switching to proxy, removes the Caddy container" rerun_proxy_removes_caddy
ok "rerun: behind another proxy, does not reload a Caddy that is not there" rerun_proxy_leaves_caddy
ok "rerun: stopped at the backup question, changes nothing" rerun_stops_at_backup
ok "rerun: shows the command that backs up this directory's site" rerun_backup_command
ok "rerun: the backup it suggests, only its owner can read" rerun_backup_private
ok "rerun: --yes, keeps the stored EAB HMAC" rerun_eab_unattended
ok "rerun: Enter at the EAB HMAC prompt, keeps the stored one" rerun_eab_enter
refused "rerun: another EAB key ID, does not reuse the old HMAC" "YATO_EAB_HMAC is missing" rerun_eab_other_key
refused "start: a container is unhealthy, says how to read its log" "logs --tail" start_fails

exit "$failed"
