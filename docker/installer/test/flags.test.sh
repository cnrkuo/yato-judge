#!/bin/sh
# Flags instead of answers, and installs with nobody to ask.
set -eu
. "$(dirname "$0")/harness.sh"

# -------------------------------------------------------------------------- unattended
no_terminal() {
  new_case no-terminal
  run_at "$c" --dir "$c/opt" --bundle "$bundle" --access lan --tls internal &&
    grep -qx 'SITE_NAME="YATO Judge"' "$c/opt/yato/.env.production"
}
yes_on_terminal() {
  new_case yes-on-terminal
  dialog "sh $installer --dir $c/opt --bundle $bundle --yes --access lan" &&
    ! grep -q 'Choose' "$c/screen" && grep -qx 'YATO_TLS="internal"' "$c/opt/yato/.env.production"
}
yes_in_background() { # with & behind it
  new_case yes-in-background
  dialog "sh -mc 'sh $installer --dir $c/opt --bundle $bundle --yes --access lan & wait'" && showed 'is ready.'
}
port_taken_unattended() {
  new_case port-taken
  echo '80 nginx' > "$c/ports"
  quiet
}
ports_taken_unattended() {
  new_case ports-taken
  printf '80 nginx\n443 apache2\n' > "$c/ports"
  quiet
}
port_taken_by_app() { # one in a container can't reach this server's 127.0.0.1
  new_case port-taken-by-app
  echo '80 docker-proxy' > "$c/ports"
  echo '80 npm' > "$c/others"
  quiet
}
port_taken_no_proxy() { new_case port-taken-proxy; echo '80 nginx' > "$c/ports"; install --yes --access lan --tls proxy; }
bad_flags() {
  new_case bad-flags
  install --yes --access internet --domain 'judge school' --owner-username mrchen --owner-email mrchen \
    --timezone Taipei --tls nothing
}
nothing_written() { [ ! -e "$c/opt" ] && ! grep -q '^sudo \(tee\|mkdir\|cp\|install\|apt-get\)' "$c/calls"; }
broken_flags() { # each first line alone would do
  new_case broken-flags
  YATO_OWNER_PASSWORD=s3cret-1 install --yes --access lan --domain "$(printf 'judge.school.edu\nbad')" \
    --lan-address "$(printf '10.0.0.5\n10.0.0.6')" --owner-username "$(printf 'mrchen\nwang')" \
    --owner-email "$(printf 'a@school.edu\nb@school.edu')"
}
no_domain_flag() { new_case no-domain-flag; install --yes; }
lone_owner_flag() ( unset YATO_OWNER_PASSWORD; new_case lone-owner; quiet --owner-username mrchen )
wrong_access() { new_case wrong-access; install --yes --access everyone; }
wrong_flag_on_terminal() {
  new_case wrong-flag-terminal
  dialog "sh $installer --dir $c/opt --bundle $bundle --access internet --domain judge" && return 0
  cat "$c/screen"; return 1
}
address_as_domain() { # 0.4 took it for a school-network site
  new_case address-as-domain
  install --yes --domain 203.0.113.9 && grep -qx 'YATO_ACCESS="lan"' "$c/opt/yato/.env.production" &&
    grep -qx 'YATO_LAN_ADDRESS="203.0.113.9"' "$c/opt/yato/.env.production"
}
no_address_unattended() {
  new_case no-address-unattended
  echo '1: lo    inet 127.0.0.1/8 scope host lo' > "$c/ipaddr"
  quiet --timezone Taipei
}
two_addresses_given() { new_case two-addresses-given; quiet --domain 10.0.0.5 --lan-address 10.0.0.6; }
internet_by_address() { new_case internet-by-address; install --yes --access internet --domain 203.0.113.9; }
short_name_flag() { # as in a Windows network; typed, it is taken for half a name
  new_case short-name
  install --yes --access lan --domain Judge && grep -qx 'YATO_DOMAIN="judge"' "$c/opt/yato/.env.production"
}
lookup_down_unattended() {
  new_case lookup-down-unattended
  echo ip.test > "$c/silent"
  install --yes --access internet --domain judge.school.edu
}

ok "unattended: no terminal, takes the defaults like --yes" no_terminal
ok "unattended: --yes on a terminal, asks nothing" yes_on_terminal
ok "unattended: --yes in the background of a terminal, isn't stopped" yes_in_background
refused_with "unattended: nginx on port 80, stops without --tls proxy" port_taken_unattended \
  "nginx is using port 80, which YATO needs." "✗ Turn nginx off, or put YATO behind it with --tls proxy."
refused_with "unattended: nginx on port 80 and Apache on 443, names both" ports_taken_unattended \
  "nginx is using port 80, which YATO needs." "apache2 is using port 443, which YATO needs." \
  "✗ Turn nginx and apache2 off, or put YATO behind apache2 with --tls proxy."
refused_with "unattended: an app in Docker on port 80, names both flags for it" port_taken_by_app \
  '✗ Turn "npm" off, or put YATO behind it with --tls proxy --proxy-address gateway.'
ok "unattended: nginx on port 80 and --tls proxy, goes behind it" port_taken_no_proxy
refused_with "unattended: several answers missing or wrong, names them all" bad_flags \
  "Checking the answers ✗ --domain" \
  "✗ --domain: A domain name has no spaces in it." "✗ --owner-email: That isn't an e-mail address." \
  "✗ --timezone: This server doesn't know the time zone Taipei." \
  "✗ --tls: Choose auto, files or proxy." "Nothing has changed on this server."
refused_with "unattended: answers with a line break in them, names them all" broken_flags \
  "✗ --domain: A domain name has no spaces in it." "✗ --lan-address: 10.0.0.5 10.0.0.6 isn't an address." \
  "✗ --owner-username: A username has 2 to 30 characters" "✗ --owner-email: That isn't an e-mail address." \
  "Nothing has changed on this server."
refused_and "unattended: a wrong answer, writes nothing" "Nothing has changed" nothing_written bad_flags
refused "unattended: the internet without a name, says both ways on" \
  "✗ --domain is missing. A site on the internet needs a name of its own. For one on the school network, use --access lan." no_domain_flag
refused "unattended: the internet with an address, asks for a name" \
  "✗ --domain: 203.0.113.9 is an address. The site needs a name, such as judge.school.edu." internet_by_address
refused_with "unattended: no address at all, says so with the rest" no_address_unattended \
  "✗ This server has no IPv4 address of its own, such as 192.168.10.5." "✗ --timezone"
refused "unattended: an address as the domain and another one, asks which" \
  "✗ --domain and --lan-address name two different addresses. Give only the one that people type." two_addresses_given
refused "unattended: one owner answer, wants all three" \
  "✗ --owner-email and YATO_OWNER_PASSWORD are missing. The owner account needs all three" lone_owner_flag
refused "unattended: nobody knows such an access, lists the choices" "--access: Choose internet, lan or both." wrong_access
refused "unattended: the public address can't be looked up, names the flag" "--public-address is missing" lookup_down_unattended
refused "flags: a wrong one on a terminal, stops too" "--domain: judge is only part of a name." wrong_flag_on_terminal
title_first() { # also when sudo wants a password
  new_case title-first
  : > "$c/sudo-asks"
  dialog "sh $installer --dir $c/opt --bundle $bundle --yes --access lan" &&
    [ "$(final_screen | head -n 1)" = 'YATO Judge 1.2.3' ] &&
    showed 'YATO Judge 1.2.3 Installing needs administrator rights. Enter the password you log in with. Checking this server'
}
dir_from_root() { # systemd and the shown commands use the folder from elsewhere
  new_case dir-from-root
  part dir <<'PART'
parse_flags --dir ''
echo "nothing $install_dir $env_file"
for given in opt ./opt/ /srv/yato/ ' /srv/my site ' ../site /srv/x/../yato /srv//yato/./; do
  parse_flags --dir "$given"
  echo "$given $install_dir $env_file"
done
PART
  cat > "$c/want" <<WANT
nothing /opt/yato /opt/yato/yato/.env.production
opt $c/opt $c/opt/yato/.env.production
./opt/ $c/opt $c/opt/yato/.env.production
/srv/yato/ /srv/yato /srv/yato/yato/.env.production
 /srv/my site  /srv/my site /srv/my site/yato/.env.production
../site ${c%/*}/site ${c%/*}/site/yato/.env.production
/srv/x/../yato /srv/yato /srv/yato/yato/.env.production
/srv//yato/./ /srv/yato /srv/yato/yato/.env.production
WANT
  ( cd "$c" && part_plain dir ) | diff "$c/want" -
}
root_as_dir() { new_case root-as-dir; ( cd "$c" && run_at "$c" --dir / --bundle "$bundle" --yes --access lan ); }
root_in_disguise() { # other ways to write it, some of them only from there
  new_case root-in-disguise
  ln -s / "$c/top"
  part dir <<'PART'
start_up
cd /
for given in // /// /. /./ /usr/.. /usr/../ . ./ .. "$CASE/top"; do
  ( parse_flags --dir "$given" ) 2>&1 | grep -qF "✗ --dir: YATO can't be installed in / itself." || echo "$given is taken"
done
PART
  part_plain dir > "$c/said" 2>&1 && [ ! -s "$c/said" ] || { cat "$c/said"; return 1; }
}
colon_in_dir() { new_case colon-in-dir; run_at "$c" --dir "$c/a:b" --bundle "$bundle" --yes --access lan; }
broken_dir() { new_case broken-dir; run_at "$c" --dir "$(printf '%s/a\nb' "$c")" --bundle "$bundle" --yes --access lan; }
ok "flags: a relative --dir, is kept from the root" dir_from_root
refused_and "flags: --dir /, asks for a folder" "✗ --dir: YATO can't be installed in / itself." nothing_written root_as_dir
ok "flags: --dir with another spelling of /, asks for a folder too" root_in_disguise
refused "flags: a colon in --dir, which Docker can't use" "✗ --dir: Docker can't use a folder with a colon in its name." colon_in_dir
refused "flags: a line break in --dir, is refused" "✗ --dir: There is a line break in it." broken_dir
ok "start: the title, comes before the password question" title_first
ok "flags: an address as the domain, is a school-network site" address_as_domain
ok "flags: a short name on the school network, is taken" short_name_flag

# ------------------------------------------------------------------------- HTTPS by flag
tls_caa_refused() {
  new_case tls-caa
  caa_fixture "$c" school.edu.tw '"0 issue \"digicert.com\""'
  install --yes --site-name Test --access both --domain judge.cs.school.edu.tw --tls auto
}
internal_internet_refused() {
  new_case tls-internal
  install --yes --site-name Test --access both --domain judge.example.edu.tw --tls internal
}
lan_uses_address() {
  new_case lan-address
  quiet &&
    grep -q '^192.168.10.5 {' "$c/opt/yato/caddy/Caddyfile" &&
    grep -qx 'YATO_DOMAIN=""' "$c/opt/yato/.env.production"
}
proxy_remote() {
  new_case proxy-remote
  install --yes --site-name Test --access lan --tls proxy --proxy-address 10.0.0.2 &&
    grep -qx 'TRUSTED_PROXIES="10.0.0.2"' "$c/opt/yato/.env.production" &&
    grep -qx 'WEB_BIND="0.0.0.0"' "$c/opt/yato/.env.production" &&
    ! grep -q '^COMPOSE_PROFILES=' "$c/opt/yato/.env.production"
}
proxy_local() { # whatever people call it: anything but 127.0.0.1 opens the port to every network
  for here in 127.0.0.1 ::1/128 192.168.10.5; do
    new_case proxy-local
    install --yes --site-name Test --access lan --tls proxy --proxy-address "$here" &&
      grep -qx 'WEB_BIND="127.0.0.1"' "$c/opt/yato/.env.production" &&
      ! grep -q '^TRUSTED_PROXIES=' "$c/opt/yato/.env.production" || return 1
  done
}
eab_flags() { install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls auto \
  --acme-ca https://acme.test/directory --eab-kid kid1; }
eab_key() {
  new_case eab
  (export YATO_EAB_HMAC=s3cret; eab_flags) &&
    grep -qF '{env.YATO_EAB_HMAC}' "$c/opt/yato/caddy/Caddyfile" &&
    ! grep -qF 's3cret' "$c/opt/yato/caddy/Caddyfile" &&
    grep -qx 'YATO_EAB_HMAC="s3cret"' "$c/opt/yato/.env.production"
}
eab_environment() { # Compose would take it from there instead of the settings
  new_case eab-environment
  : > "$c/environment"
  (export YATO_EAB_HMAC=' s3cret '; eab_flags) && grep -qx 'YATO_EAB_HMAC="s3cret"' "$c/opt/yato/.env.production" &&
    [ -s "$c/environment" ] && ! grep '^YATO_EAB_HMAC' "$c/environment"
}
eab_key_missing() { new_case eab-missing; eab_flags; }
eab_odd() {
  new_case eab-odd
  YATO_EAB_HMAC='s3c ret' install --yes --access internet --domain judge.school.edu --acme-ca 'https://acme.test/a b' --eab-kid 'kid 1'
}
certificates_in "$tmp"
flags_alone() { # each of these would change nothing
  new_case flags-alone
  install --yes --access lan --cert "$tmp/judge.crt" --key "$tmp/judge.key" --proxy-address 10.0.0.2 \
    --acme-ca https://acme.test/directory --public-address 203.0.113.7
}
key_id_alone() { new_case key-id-alone; install --yes --access internet --domain judge.school.edu --eab-kid kid1; }
only_the_typo() {
  new_case only-the-typo
  ! quiet --access lan --tls file --cert "$tmp/judge.crt" --key "$tmp/judge.key" > "$c/said" 2>&1 &&
    said '✗ --tls: Choose internal, files or proxy.' && unsaid 'goes with'
}
files_missing() { new_case files-missing; install --yes --access lan --tls files; }
files_wrong() {
  new_case files-wrong
  install --yes --access lan --domain judge.school.edu --tls files --cert "$tmp/other.crt" --key "$tmp/judge.key"
}

refused_with "tls: auto with Let's Encrypt under that CAA, offers the ways out" tls_caa_refused \
  "digicert.com" "school.edu.tw" "--acme-ca" "--tls files"
refused "tls: internal for the internet, says it is for the school network" \
  "--tls: A certificate made on this server is only for the school network." internal_internet_refused
ok "tls: lan without a domain, uses the server's address" lan_uses_address
ok "tls: proxy on another machine, publishes the site to it" proxy_remote
ok "tls: proxy on this machine, keeps loopback" proxy_local
ok "tls: an EAB key, never reaches the Caddyfile" eab_key
ok "tls: an EAB key, is saved clean and in no program's environment" eab_environment
refused "tls: an EAB key ID without its key, names the variable" "YATO_EAB_HMAC is missing" eab_key_missing
refused_with "tls: another authority with odd characters in its answers, names them all" eab_odd \
  "✗ --acme-ca: There is a space or another odd character in it." "✗ --eab-kid: There is a space or another odd character" \
  "✗ YATO_EAB_HMAC: There is a space or another odd character"
refused_with "tls: flags for another kind of certificate, says what each goes with" flags_alone \
  "✗ --cert goes with --tls files." "✗ --key goes with --tls files." "✗ --proxy-address goes with --tls proxy." \
  "✗ --acme-ca goes with --tls auto." "✗ --public-address goes with --access internet or both."
refused "tls: an EAB key ID without its authority, says what it goes with" "--eab-kid goes with --acme-ca." key_id_alone
ok "tls: a wrong kind with a certificate, names only the kind" only_the_typo
refused "tls: files without their paths, names both flags" "--cert and --key are missing" files_missing
refused "tls: a certificate for another site, says which" "--cert: This certificate isn't for judge.school.edu." files_wrong

done_testing
