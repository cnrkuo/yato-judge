#!/bin/sh
# The screen before anything changes.
set -eu
. "$(dirname "$0")/harness.sh"

owner='--owner-username mrchen --owner-email mrchen@school.edu'
export YATO_OWNER_PASSWORD=s3cret-1
school="--site-name Lab --access lan $owner"
internet="--site-name Lab --access internet --domain judge.school.edu $owner"

# -------------------------------------------------------------------------- the screen
screen_text() {
  new_case screen
  : > "$c/no-docker"
  : > "$c/ufw-active"
  look "$school" "$install_key" '\n' || return 1
  cat > "$c/want" <<'WANT'
Ready to install. Nothing has changed on this server yet.

  1  Site name   Lab
  2  Used from   the school network
  3  Address     https://192.168.10.5
  4  HTTPS       certificate made on this server
  5  Time zone   Asia/Taipei
  6  Owner       mrchen (mrchen@school.edu)

This will:
  - install Docker
  - download YATO, about 1.1 GB
  - lift an Ubuntu restriction that stops the judge's sandbox
  - open ports 80 and 443 in the firewall
It takes about 4 minutes on a fast connection.

Press Enter to install, or type a number to change a line:
WANT
  from 'Ready to install' | diff "$c/want" -
}
only_what_applies() {
  new_case only-what-applies
  os_release "$c" debian 13 trixie
  : > "$c/docker-stopped"
  look "$school" "$install_key" '\n' || return 1
  cat > "$c/want" <<'WANT'
This will:
  - start Docker
  - download YATO, about 1.1 GB
WANT
  from 'This will:' | head -n 3 | diff "$c/want" -
}
https_lines() { # line 4 for every other kind
  new_case https-lines
  certificates_in "$c"
  look "$internet" "$install_key" '\n' && showed "4 HTTPS free certificate from Let's Encrypt, renewed by itself" &&
    look "$internet --acme-ca https://acme.test/directory" "$install_key" '\n' &&
    showed '4 HTTPS certificate from acme.test, renewed by itself' &&
    look "$internet --tls files --cert $c/judge.crt --key $c/judge.key" "$install_key" '\n' &&
    showed "4 HTTPS the certificate in $c/judge.crt" &&
    look "$internet --tls proxy" "$install_key" '\n' && showed '4 HTTPS another web server here takes care of it' &&
    look "$internet --tls proxy --proxy-address 10.0.0.2" "$install_key" '\n' &&
    showed '4 HTTPS the web server at 10.0.0.2 takes care of it' || return 1
  echo '80 nginx' > "$c/ports"
  look "$internet" 'Choose [1]:' '2\n' "$install_key" '\n' && showed '4 HTTPS nginx takes care of it'
}
port_opens() { # only for a web server that can't come to 127.0.0.1, and only the first time
  opens="- open YATO's own port to every network, for the web server in front"
  new_case port-opens
  look "$internet --tls proxy --proxy-address 10.0.0.2" "$install_key" '\n' && showed "$opens" &&
    look "$internet --tls proxy --proxy-address gateway" "$install_key" '\n' && showed "$opens" &&
    look "$internet --tls proxy" "$install_key" '\n' && hid "$opens" || return 1
  running_site 1.2.3 YATO_TLS=proxy TRUSTED_PROXIES=10.0.0.2 WEB_BIND=192.168.10.5 # by hand, and kept
  look '' "$apply_key" '\n' && hid "$opens" && look '--proxy-address 10.0.0.3' "$apply_key" '\n' && showed "$opens" || return 1
  running_site 1.2.3 YATO_TLS=proxy TRUSTED_PROXIES=10.0.0.2 WEB_BIND=0.0.0.0
  look '--proxy-address 10.0.0.3' "$apply_key" '\n' && hid "$opens"
}
used_from() {
  new_case used-from
  look "$internet" "$install_key" '\n' && showed '2 Used from the internet 3 Address https://judge.school.edu' &&
    look "$internet --access both" "$install_key" '\n' && showed '2 Used from the internet, and lab computers directly'
}
unattended_screen() {
  new_case unattended-screen
  install --yes $school > "$c/said" 2>&1 &&
    says "$c/said" 'Ready to install.' '3 Address https://192.168.10.5' '6 Owner mrchen (mrchen@school.edu)' &&
    ! grep -q 'Press Enter' "$c/said"
}
nobody_yet() ( # unattended, without the three owner answers
  unset YATO_OWNER_PASSWORD
  new_case nobody-yet
  quiet > "$c/said" 2>&1 && says "$c/said" '6 Owner whoever registers first' \
    '! Register right after the install, before anyone else does.'
)

ok "review: the screen, has the approved words" screen_text
ok "review: what will happen, lists only what applies here" only_what_applies
ok "review: each kind of HTTPS, in plain words" https_lines
ok "review: a web server elsewhere, says that a port opens for it" port_opens
ok "review: who will use the site, in plain words" used_from
ok "review: unattended, is printed and doesn't wait" unattended_screen
ok "review: unattended without an owner, says to register at once" nobody_yet

# --------------------------------------------------------------------- changing a line
change_a_line() {
  new_case change-a-line
  look "$school" "$install_key" '7\n' 'Type a number from 1 to 6.' '' "$install_key" '1\n' \
    'Site name [Lab]:' 'Other\n' '1  Site name   Other' '' "$install_key" '５\n' \
    'Time zone for contest times [Asia/Taipei]:' 'Asia/Tokyo\n' '5  Time zone   Asia/Tokyo' '' "$install_key" '6\n' \
    'Username [mrchen]:' 'mslin\n' 'E-mail [mrchen@school.edu]:' '\n' 'Password' 's3cret-2\n' 'again' 's3cret-2\n' \
    '6  Owner       mslin (mrchen@school.edu)' '' "$install_key" '\n' &&
    answered site_name=Other time_zone=Asia/Tokyo owner_username=mslin
}
change_access() {
  new_case change-access
  public_dns judge.school.edu A 203.0.113.7
  look "$school" "$install_key" '2\n' 'Choose [1]:' '2\n' 'Domain name' 'judge.school.edu\n' \
    '3  Address     https://judge.school.edu' '' "4  HTTPS       free certificate from Let's Encrypt" '' \
    "$install_key" '2\n' 'Choose [2]:' '1\n' '3  Address     https://192.168.10.5' '' \
    '4  HTTPS       certificate made on this server' '' "$install_key" '\n' &&
    answered access=lan domain= lan_addr=192.168.10.5 tls_mode=internal
}
change_address() {
  new_case change-address
  look "$school" "$install_key" '3\n' '1) 192.168.10.5' '' "2) A name in the school's DNS" '' 'Choose [1]:' '2\n' \
    'Name, such as' 'judge.school.edu\n' '3  Address     https://judge.school.edu' '' "$install_key" '\n' &&
    answered access=lan domain=judge.school.edu
}
change_domain() {
  new_case change-domain
  public_dns new.school.edu A 203.0.113.7
  look "$internet" "$install_key" '3\n' 'Domain name, such as judge.school.edu [judge.school.edu]:' 'new.school.edu\n' \
    '3  Address     https://new.school.edu' '' "$install_key" '\n' && answered domain=new.school.edu
}

nginx_stops() { rm "${c:?}/ports"; }
ports_still_taken() { # after going behind nginx, line 4 back to a certificate of YATO's own
  new_case ports-still-taken
  printf '80 nginx\n443 nginx\n' > "$c/ports"
  look "$school" 'Choose [1]:' '2\n' "$install_key" '4\n' 'Choose [3]:' '1\n' \
    'Type a number to change a line:' '\n' 'Line 4 needs another answer first.' 'do nginx_stops' \
    'Type a number to change a line:' '4\n' 'Choose [1]:' '\n' "$install_key" '\n' &&
    showed '4 HTTPS certificate made on this server ✗ This needs ports 80 and 443, which nginx is using.' \
      'Turn it off in another terminal, then type 4 again. Or type 4 and choose another web server in front.' &&
    answered tls_mode=internal
}
away_from_the_front() { # a site behind another web server, whose ports nobody has looked at yet
  new_case away-from-the-front
  installed_site 1.2.3 YATO_TLS=proxy YATO_ACCESS=both YATO_DOMAIN=judge.school.edu
  public_dns judge.school.edu A 203.0.113.7
  printf '80 nginx\n443 apache2\n' > "$c/ports"
  look '' "$apply_key" '4\n' 'Choose [4]:' '1\n' 'Type a number to change a line:' '4\n' 'Choose [1]:' '4\n' \
    'if it runs elsewhere [127.0.0.1]:' '\n' "$apply_key" '\n' &&
    showed '✗ This needs ports 80 and 443, which nginx and apache2 are using. Turn them off in another terminal,' &&
    answered tls_mode=proxy proxy_address=127.0.0.1
}

ok "review: a number, asks that line again and comes back" change_a_line
ok "review: line 4 needs ports that nginx still has, wants it off first" ports_still_taken
ok "review: line 4 on a site behind another web server, looks at its ports" away_from_the_front
ok "review: from the school network to the internet and back, changes address and HTTPS" change_access
ok "review: line 3 on the school network, offers a name" change_address
ok "review: line 3 on the internet, asks for the name" change_domain

# ------------------------------------------------------------- nothing before Enter
early_enter() { # pressed while the checks still run
  new_case early-enter
  if look "$school" 'Checking this server' '\n\n\n' "$install_key" '\003'; then return 1; fi
  showed 'Stopped. Nothing has changed on this server.' && [ ! -e "$c/answers" ]
}
waits() { # a server that is slow or silent keeps nobody waiting for long, and never without a word
  new_case waits
  look "$internet" "$install_key" '\n' || return 1
  if grep '^curl' "$c/calls" | grep -vE -- '--max-time ([1-9]|1[0-9]|20) '; then return 1; fi
  printf '  - %s\n' 'Asking the download servers' "Looking up this server's address" 'Looking up judge.school.edu' > "$c/want"
  tr '\r' '\n' < "$c/screen" | sed "$colours" | grep -E '^  - (Asking|Looking)' | diff "$c/want" - || return 1
  if final_screen | grep -E -- '- (Asking|Looking)'; then echo 'still there'; return 1; fi
}
untouched() { # untouched: nothing outside the temporary folder was written
  [ ! -e "$c/opt" ] && [ ! -e "$c/apt" ] && [ -z "$(find "$c/sysctl" "$c/systemd" -type f)" ] &&
    ! grep -E '^sudo (-n )?(tee|mkdir|cp|install|apt-get|mv|chmod|systemctl|sysctl) |^docker .* (up|pull|rm) |ufw allow' "$c/calls"
}
stopped_anywhere() ( # after 0, 1, 2 … answers, with Ctrl-C and with a terminal that goes away
  unset YATO_OWNER_PASSWORD
  stop_after=0
  while [ "$stop_after" -le 7 ]; do
    new_case "stopped-after-$stop_after"
    set -- 'Site name' '\n' 'Choose' '2\n' 'Domain name' 'judge.school.edu\n' 'Username' 'mrchen\n' \
      'E-mail' 'mrchen@school.edu\n' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' "$install_key" '\n'
    keep=$((stop_after * 2 + 1)) number=0
    for word in "$@"; do
      number=$((number + 1))
      if [ "$number" -le "$keep" ]; then set -- "$@" "$word"; fi
      shift
    done
    dialog "sh $installer --dir $c/opt --bundle $bundle" "$@" '\003' || true
    showed 'Stopped. Nothing has changed on this server.' && untouched || { echo "after $stop_after answers"; return 1; }
    stop_after=$((stop_after + 1))
  done
)
answers_end() { # the connection drops: no more input
  new_case answers-end
  printf 'Lab\n' > "$c/tty"
  if run_at "$c" --dir "$c/opt" --bundle "$bundle" > "$c/said" 2>&1; then return 1; fi
  says "$c/said" 'Stopped. Nothing has changed on this server.' && untouched
}

ok "review: what takes a moment, is named meanwhile and has an end" waits
ok "review: Enter pressed during the checks, does not answer it" early_enter
ok "review: stopped at any question, has written nothing" stopped_anywhere
ok "review: the terminal goes away, has written nothing" answers_end

done_testing
