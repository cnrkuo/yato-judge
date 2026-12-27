#!/bin/sh
# Running the installer again.
set -eu
. "$(dirname "$0")/harness.sh"

# ------------------------------------------------------------------------ installed already
settings_now() { sed -e '/^#/d' -e '/^$/d' "$c/opt/yato/.env.production" | LC_ALL=C sort; }
one_enter_upgrade() {
  new_case one-enter
  installed_site 1.2.0 'SITE_NAME="Lab Judge"' SITE_TIMEZONE=Asia/Tokyo 'MAX_UPLOAD_MB=512'
  settings_now > "$c/before"
  dialog "sh $installer --dir $c/opt --bundle $bundle" "$upgrade_key" '\n' &&
    settings_now | diff "$c/before" - && grep -q 'YATO_TAG:-1.2.3' "$c/opt/yato/compose.prod.yaml" || return 1
  cat > "$c/want" <<'WANT'
Lab Judge runs YATO 1.2.0. This brings it to 1.2.3.

  1  Site name   Lab Judge
  2  Used from   the school network
  3  Address     https://192.168.10.5
  4  HTTPS       certificate made on this server
  5  Time zone   Asia/Tokyo

This will:
  - download YATO 1.2.3, up to 1.1 GB, while the site keeps running
  - lift an Ubuntu restriction that stops the judge's sandbox
  - take the site offline for about a minute

Back up the database first, because the new version may change it. Run this in
another terminal:
  (umask 077; sudo docker exec yato-postgres-1 pg_dump -U yato -Fc yato > yato.dump)

Press Enter to upgrade, or type a number to change a line:
WANT
  from 'Lab Judge runs' | sed '/^Press Enter/q' | diff "$c/want" -
}
linked_folder() { # somebody has moved YATO's folder and left a link
  new_case linked-folder
  installed_site 1.2.0 POSTGRES_PASSWORD=theirs
  mv "$c/opt/yato" "$c/disk"
  ln -s "$c/disk" "$c/opt/yato"
  upgraded && [ -L "$c/opt/yato" ] && [ "$(settings POSTGRES_PASSWORD)" = theirs ] &&
    grep -q 'YATO_TAG:-1.2.3' "$c/disk/compose.prod.yaml"
}
backup_private() {
  new_case backup-private
  installed_site 1.2.0
  look '' "$upgrade_key" '\003' || true
  command=$(final_screen | grep pg_dump) || return 1
  (umask 022; cd "$c" && run_with "$c" /nonexistent sh -c "$command") && [ "$(stat -c %a "$c/yato.dump")" = 600 ]
}
# After `curl … | sudo sh` the installer is root, but other terminals aren't.
backup_below_sudo() {
  new_case backup-below-sudo
  : > "$c/root"
  installed_site 1.2.0
  export SUDO_USER=teacher
  look '' "$upgrade_key" '\003' || true
  unset SUDO_USER
  showed '(umask 077; sudo docker exec yato-postgres-1 pg_dump -U yato -Fc yato > yato.dump)'
}
backup_as_root() { # there may be no sudo at all
  new_case backup-as-root
  : > "$c/root"
  installed_site 1.2.0
  look '' "$upgrade_key" '\003' || true
  showed '(umask 077; docker exec yato-postgres-1 pg_dump -U yato -Fc yato > yato.dump)'
}
project_in_shell() { # for another program of theirs; sudo keeps it from Compose
  new_case project-in-shell
  running_site 1.2.3
  ( export COMPOSE_PROJECT_NAME=homework; upgraded ) && says "$c/said" 'Test already runs YATO 1.2.3.' &&
    ! grep -q homework "$c/calls" || return 1
  # As root it reaches Compose, so the installer must take it too.
  new_case project-as-root
  : > "$c/root"
  running_site 1.2.3
  echo homework_postgres > "$c/volumes"
  ( export COMPOSE_PROJECT_NAME=homework; look '' "$apply_key" '\n' ) && ! grep -q 'project=yato' "$c/calls"
}
same_version() {
  new_case same-version
  installed_site 1.2.3
  for name in api web judge; do echo "ghcr.io/cnrkuo/yato-judge/$name:1.2.3"; done > "$c/images"
  : > "$c/sysctl/99-yato.conf"
  echo 0 > "$c/restriction"
  look '' "$apply_key" '\n' &&
    showed 'Test already runs YATO 1.2.3.' && hid 'This will:' && hid pg_dump
}
halfway() { # the new files are in place, but the old version still runs
  new_case halfway
  installed_site 1.2.3
  echo 1.2.0 > "$c/api-version"
  look '' "$upgrade_key" '\n' && showed 'Test runs YATO 1.2.0. This brings it to 1.2.3.' 'take the site offline'
}
not_running() {
  new_case not-running
  installed_site 1.2.3
  : > "$c/containers"
  look '' "$start_key" '\n' && showed "Test has YATO 1.2.3, but it isn't running."
}
docker_off() { # Docker can't be asked about the site then
  new_case docker-off
  installed_site 1.2.3
  : > "$c/docker-stopped"
  mkdir -p "$c/docker/volumes/yato_postgres"
  dialog "sh $installer --dir $c/opt --bundle $bundle" "$start_key" '\n' &&
    showed "- Docker isn't running, so the installer will start it" "Test has YATO 1.2.3, but it isn't running." \
      'This will: - start Docker' '✓ Docker started' 'Test is ready.' && grep -q '^systemctl enable --now docker' "$c/calls"
}
upgrade_while_off() {
  new_case upgrade-while-off
  installed_site 1.2.0
  : > "$c/containers"
  look '' "$upgrade_key" '\n' && showed 'Test has YATO 1.2.0. This brings it to 1.2.3.' '- download YATO 1.2.3, up to 1.1 GB' &&
    hid 'while the site keeps running' && hid 'offline'
}
older_installer() { new_case older-installer; installed_site 1.3.0; install --yes; }
older_than_files() { new_case older-than-files; installed_site 1.3.0 YATO_TAG=1.2.0; install --yes; }
pinned() {
  new_case pinned
  installed_site 1.2.0 YATO_TAG=1.1.0
  dialog "sh $installer --dir $c/opt --bundle $bundle" "$upgrade_key" '\n' &&
    showed 'Test runs YATO 1.1.0. This brings it to 1.2.3.' \
      '! The settings file holds YATO at 1.1.0 (YATO_TAG). Upgrading removes that line.' &&
    ! grep -q '^YATO_TAG=' "$c/opt/yato/.env.production"
}
unknown_version() {
  new_case unknown-version
  installed_site 1.2.0 YATO_TAG=latest
  look '' "$upgrade_key" '\n' && showed 'Test is installed already. This brings it to 1.2.3.' 'holds YATO at latest (YATO_TAG)'
}
unfinished() {
  new_case unfinished
  installed_site 1.2.3 'YATO_OWNER_USERNAME="mrchen"' 'YATO_OWNER_EMAIL="mrchen@school.edu"'
  rm "${c:?}/volumes"
  look '' "The owner's password isn't saved, so type it once more." '' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' \
    "$install_key" '\n' && showed 'Ready to finish the install that was stopped.' '6 Owner mrchen (mrchen@school.edu)'
}
front_is() { # front_is <WEB_BIND> <TRUSTED_PROXIES>: in the settings now
  [ "$(settings WEB_BIND)/$(settings TRUSTED_PROXIES)" = "$1/$2" ] ||
    { grep '^WEB_BIND\|^TRUSTED' "$c/opt/yato/.env.production"; return 1; }
}
by_hand() {
  new_case by-hand
  installed_site 1.2.0
  sed -i '/^YATO_\|^COMPOSE_PROFILES/d' "$c/opt/yato/.env.production"
  echo 'TRUSTED_PROXIES=10.0.0.2' >> "$c/opt/yato/.env.production"
  look '' 'Who will use the site?' '' 'Choose' '\n' "$upgrade_key" '\n' &&
    showed '4 HTTPS the web server at 10.0.0.2 takes care of it'
}
by_hand_several() { # the first of them is here, and the site still lets the other one in
  new_case by-hand-several
  installed_site 1.2.0 WEB_BIND=0.0.0.0
  sed -i '/^YATO_\|^COMPOSE_PROFILES/d' "$c/opt/yato/.env.production"
  echo 'TRUSTED_PROXIES="127.0.0.1 10.0.0.2"' >> "$c/opt/yato/.env.production"
  install --yes --access lan > "$c/said" 2>&1 && front_is 0.0.0.0 '127.0.0.1 10.0.0.2'
}
stopped_at_review() {
  new_case stopped-at-review
  installed_site 1.2.0
  find "$c/opt" -type f -exec md5sum {} + > "$c/before"
  dialog "sh $installer --dir $c/opt --bundle $bundle" "$upgrade_key" '1\n' 'Site name' 'New\n' "$upgrade_key" '\003' || true
  showed 'Stopped. Nothing has changed on this server.' && find "$c/opt" -type f -exec md5sum {} + | diff "$c/before" -
}

ok "installed: one Enter, upgrades and keeps every setting" one_enter_upgrade
ok "installed: its folder is a link, keeps the link and what is there" linked_folder
ok "installed: the backup it suggests, only its owner can read" backup_private
ok "installed: an upgrade through sudo sh, gives a backup command for other terminals" backup_below_sudo
ok "installed: an upgrade as root, gives a backup command without sudo" backup_as_root
ok "installed: another project's name in the shell, still finds the site" project_in_shell
ok "installed: the same version, says so and applies the settings" same_version
ok "installed: an upgrade that was stopped halfway, is offered again" halfway
ok "installed: the same version, but it isn't running, offers to start it" not_running
ok "installed: Docker itself is off, starts it and the site" docker_off
ok "installed: an upgrade while the site is off, doesn't promise that it keeps running" upgrade_while_off
refused_with "installed: an older installer, is refused" older_installer \
  "✗ This installer is for 1.2.3, but this site runs 1.3.0." "Nothing has changed on this server."
refused "installed: held at an old version, still knows the newer database" \
  "this site runs 1.3.0" older_than_files
ok "installed: a version pinned by hand, is shown and removed" pinned
ok "installed: a version nobody can name, is upgraded" unknown_version
ok "installed: set up by hand, keeps the web server in front" by_hand
ok "installed: set up by hand with several of them, keeps them all" by_hand_several
ok "installed: stopped at the screen, changes nothing" stopped_at_review
ok "unfinished: the answers are remembered, only the password is asked" unfinished

# ------------------------------------------------------------ another web server in front
port_by_hand() { # somebody has closed it to all but one network, and nothing says to open it
  while read -r bind proxies; do
    new_case port-by-hand
    running_site 1.2.0 YATO_TLS=proxy "WEB_BIND=$bind" "TRUSTED_PROXIES=\"$proxies\""
    upgraded < /dev/null && front_is "$bind" "$proxies" || return 1
  done <<'SITES'
172.17.0.1 gateway
127.0.0.1 gateway 173.245.48.0/20
192.168.10.5 10.0.0.2
SITES
}
front_by_own_address() { # its web server may send visitors to that address, not to 127.0.0.1
  new_case front-own-address
  running_site 1.2.0 YATO_TLS=proxy WEB_BIND=0.0.0.0 TRUSTED_PROXIES=192.168.10.5
  install --yes --proxy-address 192.168.10.5 > "$c/said" 2>&1 && front_is 0.0.0.0 192.168.10.5
}
front_repaired() { # an older installer opened the port for these, and then nobody could sign in
  for here in ::1 '127.0.0.1 ::1'; do
    new_case front-repaired
    running_site 1.2.0 YATO_TLS=proxy WEB_BIND=0.0.0.0 "TRUSTED_PROXIES=\"$here\""
    upgraded && front_is 127.0.0.1 '' || return 1
  done
}
front_moves() { # and with it the port opens to everyone
  new_case front-moves
  running_site 1.2.3 YATO_TLS=proxy
  install --yes --proxy-address localhost > "$c/said" 2>&1 && front_is 127.0.0.1 '' && unsaid 'Port 3000' || return 1
  install --yes --proxy-address 10.0.0.2 > "$c/said" 2>&1 && front_is 0.0.0.0 10.0.0.2 &&
    said 'Port 3000 on this server is open to everyone who can reach it' || return 1
  upgraded && front_is 0.0.0.0 10.0.0.2 && unsaid 'Port 3000' || return 1 # it is known by now
  new_case front-moves-usual-port # without a line for it in the settings
  running_site 1.2.3 YATO_TLS=proxy WEB_PORT=
  install --yes --proxy-address 10.0.0.2 > "$c/said" 2>&1 && said 'Port 3000 on this server is open'
}

ok "web server in front: a port closed by hand, stays closed" port_by_hand
ok "web server in front: known by this server's own address, stays so" front_by_own_address
ok "web server in front: on this server but the port is open, closes it" front_repaired
ok "web server in front: moves to another computer, opens the port and says so" front_moves

# --------------------------------------------------------------------- changing the kind
first_internet() { install --yes --site-name Test --access internet --domain a.example --tls auto; }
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
  echo mrchen > "$c/accounts"
  dialog "sh $installer --dir $c/opt --bundle $bundle" "$apply_key" '4\n' 'Choose [3]:' '3\n' \
    'Directory address' '\n' 'Key ID' '\n' 'HMAC key (hidden) [keep the saved one]:' '\n' \
    "$apply_key" '\n' && eab_kept
}
rerun_eab_other_key() {
  new_case rerun-eab-other
  eab_site && install --yes --eab-kid kid2
}
unset YATO_OWNER_PASSWORD

ok "rerun: switching to another web server in front, removes the Caddy container" rerun_proxy_removes_caddy
ok "rerun: behind another web server, does not reload a Caddy that is not there" rerun_proxy_leaves_caddy
ok "rerun: --yes, keeps the stored EAB HMAC" rerun_eab_unattended
ok "rerun: Enter at the EAB HMAC question, keeps the stored one" rerun_eab_enter
refused "rerun: another EAB key ID, does not reuse the old HMAC" "YATO_EAB_HMAC is missing" rerun_eab_other_key

done_testing
