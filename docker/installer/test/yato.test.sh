#!/bin/sh
# The `yato` command: status, logs and help.
set -eu
. "$(dirname "$0")/harness.sh"

yato() { # yato <argument…>: through the link the installer makes, without a terminal
  [ -e "$c/bin/yato" ] || ln -s "$c/opt/yato/docker/yato.sh" "$c/bin/yato"
  run_with "$c" /nonexistent sh "$c/bin/yato" "$@"
}
works() { yato status > "$c/said" 2>&1 || { cat "$c/said"; return 1; }; }
trouble() { # trouble <message…>: status returns 1 and says all this
  if yato status > "$c/said" 2>&1; then echo 'returned 0'; cat "$c/said"; return 1; fi
  said "$@" || { cat "$c/said"; return 1; }
}
day() { LC_ALL=C date -d "$1" '+%-d %B %Y'; }
one_liner='curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh'
installer_line() { echo "$one_liner -s -- --dir $c/opt"; } # sh takes a bare --dir for a flag of its own
served_until() { # served_until <days>: a certificate visitors get; its last day in $last_day
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj /CN=judge.school.edu \
    -addext subjectAltName=DNS:judge.school.edu -days "$1" -keyout "$c/served.key" -out "$c/served.crt" 2> /dev/null
  last_day=$(day "+$1 days")
}
online() { # online <case> [<settings line>…]: a running site on the internet with its certificate
  new_case "$1"; shift
  running_site 1.2.3 YATO_ACCESS=internet YATO_DOMAIN=judge.school.edu YATO_PUBLIC_ADDRESS=203.0.113.7 YATO_TLS=auto "$@"
  public_dns judge.school.edu A 203.0.113.7
  served_until 60
}

# ------------------------------------------------------------------------------ status
status_ok() {
  new_case status-ok
  running_site 1.2.3
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj '/CN=Caddy Local Authority' \
    -days 3600 -keyout "$c/ca.key" -out "$c/ca.crt" 2> /dev/null
  works || return 1
  cat > "$c/want" <<WANT
Test, YATO 1.2.3
  ✓ https://192.168.10.5 opens
  ✓ The certificate made here is valid until $(day '+3600 days')
  ✓ The judge is ready
  ✓ 42 GB of disk space free

The file yato-ca.crt, which lab computers trust, has this SHA-256:
  $(sha256sum "$c/ca.crt" | cut -d ' ' -f 1)
WANT
  diff "$c/said" "$c/want"
}
status_online() {
  online status-online
  works || return 1
  cat > "$c/want" <<WANT
Test, YATO 1.2.3
  ✓ https://judge.school.edu opens
  ✓ The certificate is valid until $last_day and renews by itself
  ✓ The judge is ready
  ✓ 42 GB of disk space free
WANT
  diff "$c/said" "$c/want"
}
status_changes_nothing() {
  online status-looks-only
  ln -s "$c/opt/yato/docker/yato.sh" "$c/bin/yato"
  find "$c/opt" "$c/sysctl" "$c/systemd" "$c/bin" -exec ls -ld --time-style=full-iso {} + > "$c/before"
  works && find "$c/opt" "$c/sysctl" "$c/systemd" "$c/bin" -exec ls -ld --time-style=full-iso {} + | diff "$c/before" - &&
    ! grep -E 'compose.* (up|pull|rm|restart)|caddy reload' "$c/calls"
}
refusal() { # refusal <seconds ago>
  printf '{"level":"error","ts":%s.6,"logger":"tls.obtain","msg":"could not get certificate from issuer","identifier":"judge.school.edu","issuer":"acme-v02.api.letsencrypt.org-directory","error":"HTTP 400 urn:ietf:params:acme:error:connection - 203.0.113.7: Connection refused"}\n' \
    "$(($(date +%s) - $1))"
}
status_no_certificate() { # and it doesn't make Caddy ask: a program that does so every minute would use up the tries
  online status-no-certificate
  rm "${c:?}/served.crt"
  echo no-certificate > "$c/visit"
  { refusal 7200; echo '{"level":"info","ts":1,"msg":"something else"}'; } > "$c/log-caddy"
  yato status > "$c/said" 2>&1 && returned=0 || returned=$?
  said "✗ Let's Encrypt gave the site no certificate" '✓ The judge is ready' \
    'It says: "203.0.113.7: Connection refused"' "It can't reach this server." || return 90
  unsaid 'certificate is valid' || return 91
  if grep -q 'caddy reload' "$c/calls"; then return 92; fi
  return "$returned"
}
status_retries() {
  online status-retries
  rm "${c:?}/served.crt"
  echo opens-after-reload > "$c/visit"
  refusal 7200 > "$c/log-caddy"
  ln -s "$c/opt/yato/docker/yato.sh" "$c/bin/yato"
  dialog "sh $c/bin/yato status" 'so the site asks' '' &&
    showed "asks Let's Encrypt for its certificate again" '✓ https://judge.school.edu opens' && grep -q 'caddy reload' "$c/calls"
}
status_retries_running_try() { # Caddy was asking already: the reload cancels that try, which nobody refused
  online status-retries-running-try
  rm "${c:?}/served.crt"
  echo opens-after-reload > "$c/visit"
  touch "$c/asking"
  refusal 7200 > "$c/log-caddy"
  ln -s "$c/opt/yato/docker/yato.sh" "$c/bin/yato"
  dialog "sh $c/bin/yato status" 'so the site asks' '' || return 1
  grep -q 'context canceled' "$c/log-caddy" && showed '✓ https://judge.school.edu opens'
}
status_elsewhere() {
  online status-elsewhere
  public_dns judge.school.edu A 104.21.5.5
  trouble "✗ judge.school.edu doesn't lead here" 'It needs this DNS record: judge.school.edu A 203.0.113.7' \
    'Today the name answers: 104.21.5.5' && unsaid 'judge.school.edu opens'
}
status_new_address() { # the provider gave this server another one, and the name follows it
  online status-new-address YATO_PUBLIC_ADDRESS=203.0.113.99
  works && said '✓ https://judge.school.edu opens'
}
has_address() { # has_address <address>: the network gave the server this one
  echo "2: eth0    inet $1/24 brd 192.168.10.255 scope global dynamic eth0" > "$c/ipaddr"
}
status_lost_address() { # it still answers itself, but nobody else
  new_case status-lost-address
  running_site 1.2.3
  has_address 192.168.10.77
  echo nobody > "$c/at-192.168.10.5"
  yato status > "$c/said" 2>&1 && return 1
  cat > "$c/want" <<WANT
Test, YATO 1.2.3
  ✗ This server doesn't have the address 192.168.10.5
  ✓ The judge is ready
  ✓ 42 GB of disk space free

It has 192.168.10.77. Unless something passes visitors on to it, lab computers
can't open the site.

Ask whoever runs the network to always give it 192.168.10.5. Or run the
installer again and type 3 to change the address:
  $(installer_line)
Then check again with:
  yato status
WANT
  diff "$c/said" "$c/want"
}
status_passed_on() { # such as from the computer that this virtual one runs on
  new_case status-passed-on
  running_site 1.2.3
  has_address 10.0.2.15
  works && said '✓ https://192.168.10.5 opens'
}
status_no_address() {
  new_case status-no-address
  running_site 1.2.3
  echo '1: lo    inet 127.0.0.1/8 scope host lo' > "$c/ipaddr"
  echo nobody > "$c/at-192.168.10.5"
  trouble "✗ This server doesn't have the address 192.168.10.5" \
    'It has none at all. Check its network cable, then check again with: yato status'
}
status_name_moved() { # the school's DNS leads to the new address already
  new_case status-name-moved
  running_site 1.2.3 YATO_DOMAIN=judge.school.edu
  has_address 192.168.10.77
  echo 'judge.school.edu 192.168.10.77' > "$c/hosts"
  echo nobody > "$c/at-192.168.10.5"
  works && said '✓ https://judge.school.edu opens'
}
status_unknown_name() { # it may well work for lab computers, which ask another DNS
  new_case status-unknown-name
  running_site 1.2.3 YATO_DOMAIN=judge.school.edu
  works && said "! This server can't find judge.school.edu in the DNS." \
    'On a lab computer, `nslookup judge.school.edu` must answer 192.168.10.5.' && unsaid 'judge.school.edu opens'
}
status_inside_only() { # the public DNS is blocked, and the school's own has the record for lab computers
  online status-inside-only YATO_ACCESS=both
  echo doh.test > "$c/silent"
  echo 'judge.school.edu 192.168.10.5' > "$c/hosts"
  works && said '✓ https://judge.school.edu opens' "✓ The certificate is valid until $last_day"
}
status_unknown_authority() {
  online status-unknown-authority YATO_ACCESS=lan YATO_TLS=files YATO_CERT=/etc/ssl/judge.crt YATO_KEY=/etc/ssl/judge.key
  echo 'judge.school.edu 192.168.10.5' > "$c/hosts"
  echo unknown-authority > "$c/visit"
  works && said "! https://judge.school.edu opens, but this server doesn't know who signed its certificate." \
    "✓ The certificate is valid until $last_day"  && unsaid 'renews by itself'
}
status_expires_soon() {
  online status-expires-soon YATO_ACCESS=lan YATO_TLS=files YATO_CERT=/etc/ssl/judge.crt YATO_KEY=/etc/ssl/judge.key
  echo 'judge.school.edu 192.168.10.5' > "$c/hosts"
  served_until 5
  works && said "! The certificate expires on $last_day. Put a new one at /etc/ssl/judge.crt. The site notices within a minute."
}
status_front() {
  online status-front YATO_TLS=proxy WEB_PORT=3002
  works && said '✓ https://judge.school.edu opens' && unsaid 'certificate' || return 1
  echo other-page > "$c/visit"
  trouble "✗ The web server in front doesn't send visitors here" 'Send them to http://127.0.0.1:3002'
}
status_front_forms() { # the page opens, and every form is refused
  online status-front-forms YATO_TLS=proxy
  : > "$c/forms-refused"
  trouble '✗ Nobody can sign in' 'must send YATO the headers Host, X-Forwarded-For and X-Forwarded-Proto.' &&
    unsaid 'opens' && unsaid 'YATO believes them'
}
status_judge_fails() { # its own reason
  online status-judge
  echo 'Restarting (1) 5 seconds ago' > "$c/status-judge"
  echo '2026-12-26 [FATAL] the sandbox cannot start: user namespaces are off' > "$c/log-judge"
  trouble "✗ The judge isn't running" 'The judge did not start: the sandbox cannot start: user namespaces are off' \
    '✓ https://judge.school.edu opens'
}
status_judge_plain() { # an image without a health check, as before 0.5
  online status-judge-plain
  echo 'Up 31 seconds' > "$c/status-judge"
  works && said '✓ The judge is ready' || return 1
  echo 'Up 31 seconds (unhealthy)' > "$c/status-judge"
  trouble "✗ The judge isn't running" || return 1
  echo 'Exited (1) 2 minutes ago' > "$c/status-judge"
  trouble "✗ The judge isn't running"
}
status_judge_silent() {
  online status-judge-silent
  : > "$c/judge-silent"
  trouble "✗ The site doesn't hear from the judge. What it says: \`yato logs judge\`"
}
status_down() {
  online status-down
  : > "$c/site-down"
  echo 'Restarting (1) 5 seconds ago' > "$c/status-api"
  trouble "✗ YATO doesn't answer" 'What it says: yato logs api' && unsaid 'opens'
}
status_port_taken() { # after a restart, another program was there first, and the web server in front shows its page
  online status-port-taken YATO_TLS=proxy
  sed -i '/^web /d' "$c/containers"
  echo '3000 node' > "$c/ports"
  echo other-page | tee "$c/own-port" > "$c/visit"
  trouble "✗ YATO doesn't answer" 'node is using port 3000, which YATO needs. Turn it off, then start the site with:' \
    "sh $c/opt/yato/docker/prod.sh" && unsaid 'opens' && unsaid 'yato logs'
}
status_down_at_school() { # and nothing else is worth saying then
  new_case status-down-at-school
  running_site 1.2.3
  : > "$c/site-down"
  : > "$c/judge-silent"
  trouble "✗ YATO doesn't answer" && unsaid 'No such file' && unsaid 'hear from the judge' && unsaid SHA-256 || return 1
  rm "${c:?}/site-down"
  echo certificate > "$c/ca.crt"
  trouble "✗ The site doesn't hear from the judge." && unsaid SHA-256
}
status_closed() { # Caddy has stopped, which isn't the authority's doing
  new_case status-closed
  running_site 1.2.3
  echo nobody > "$c/visit"
  trouble "✗ https://192.168.10.5 doesn't open" 'What it says: yato logs caddy' && unsaid "Let's Encrypt" || return 1
  online status-closed-online
  rm "${c:?}/served.crt"
  echo nobody > "$c/visit"
  trouble "✗ https://judge.school.edu doesn't open" 'What it says: yato logs caddy' && unsaid "Let's Encrypt" || return 1
  # What is wrong on this server comes before what is wrong in the DNS.
  public_dns judge.school.edu A 104.21.5.5
  trouble "✗ https://judge.school.edu doesn't open"
}
status_starting() { # right after a power cut
  online status-starting
  echo 'Up 8 seconds (health: starting)' > "$c/status-judge"
  trouble '✗ The judge is still starting' 'In a minute, check again with: yato status' && unsaid 'yato logs' || return 1
  : > "$c/site-down"
  echo 'Up 8 seconds (health: starting)' > "$c/status-api"
  trouble "✗ YATO doesn't answer" 'It is still starting. In a minute, check again with: yato status' && unsaid 'yato logs'
}
status_by_hand() { # started with docker/prod.sh: nobody told it its address
  new_case status-by-hand
  running_site 1.2.3
  sed -i '/^YATO_/d' "$c/opt/yato/.env.production"
  works && said '✓ YATO answers on port 3000' '✓ The judge is ready' && unsaid https:// certificate
}
status_disk() {
  online status-disk
  echo 2929688 > "$c/free"
  works && said '! Only 3 GB of disk space free. With a full disk, the site stops.'
}
status_newer() {
  online status-newer
  echo 1.3.0 > "$c/newest"
  works && said "- YATO 1.3.0 is out. To get it, run the installer again: $(installer_line)" || return 1
  echo github.com > "$c/silent"
  works && unsaid 'is out'
}
status_waits() { # where a school blocks one of these servers, each takes eight seconds
  online status-waits
  ln -s "$c/opt/yato/docker/yato.sh" "$c/bin/yato"
  dialog "sh $c/bin/yato status" 'Looking up judge.school.edu' '' 'Looking for a newer version' '' || return 1
  if final_screen | grep Looking; then echo 'still there'; return 1; fi
}
status_stopped() {
  online status-stopped
  : > "$c/containers"
  trouble "✗ The site isn't running" "Start it with: sudo sh $c/opt/yato/docker/prod.sh"
}
status_docker_stopped() {
  online status-docker
  : > "$c/docker-stopped"
  mkdir -p "$c/docker/volumes/yato_postgres"
  trouble "✗ Docker isn't running, so the site is offline" 'Start it with: sudo systemctl start docker'
}
typed_yato() { # typed_yato <argument…>: on a terminal, for a site at school
  running_site 1.2.3
  echo certificate > "$c/ca.crt"
  ln -s "$c/opt/yato/docker/yato.sh" "$c/bin/yato"
  dialog "sh $c/bin/yato $*"
}
status_no_input() { # what people type meanwhile is for their shell
  new_case status-no-input
  typed_yato status || true
  grep -q ' exec -T caddy cat ' "$c/calls" || return 1
  [ ! -e "$c/keyboard" ] || { cat "$c/keyboard"; return 1; }
}
status_unfinished() {
  new_case status-unfinished
  installed_site 1.2.3
  rm "${c:?}/volumes" "${c:?}/containers"
  trouble 'The install was stopped halfway. To finish it, run the installer again:' "$(installer_line)"
}
status_nothing() {
  new_case status-nothing
  installed_site 1.2.3
  rm "${c:?}/volumes" "${c:?}/containers" "${c:?}/opt/yato/.env.production"
  trouble "YATO isn't installed in $c/opt."
}

ok "status: everything works, exits 0 and shows the fingerprint of its own authority" status_ok
ok "status: a site on the internet, says until when the certificate is valid" status_online
ok "status: a healthy site, changes nothing" status_changes_nothing
exits "status: the certificate is missing, says why, leaves Caddy alone and exits 1" 1 status_no_certificate
ok "status: the name leads here now, Caddy tries again at once" status_retries
ok "status: a try that the reload cancels, is no refusal" status_retries_running_try
ok "status: the name leads elsewhere, gives the record" status_elsewhere
ok "status: the server's public address has changed with the name, works" status_new_address
ok "status: the network gave the server another address, says that nobody gets here" status_lost_address
ok "status: another address, but something passes visitors on, works" status_passed_on
ok "status: no address at all, says to check the cable" status_no_address
ok "status: another address, and the school's DNS leads to it, works" status_name_moved
ok "status: this server's DNS doesn't know the name, gives the check and exits 0" status_unknown_name
ok "status: only the school's DNS answers, and leads here, works" status_inside_only
ok "status: an authority this server doesn't know, warns and exits 0" status_unknown_authority
ok "status: own certificate that expires soon, warns" status_expires_soon
ok "status: another web server in front, asks it" status_front
ok "status: YATO refuses forms from the web server in front, returns 1 and names the headers" status_front_forms
ok "status: the judge can't start, gives its reason" status_judge_fails
ok "status: a judge that says nothing about its health, asks the site" status_judge_plain
ok "status: the judge doesn't report in, says so" status_judge_silent
ok "status: the site doesn't answer, names the part in trouble" status_down
ok "status: another program has the site's port, names it" status_port_taken
ok "status: YATO doesn't answer, says nothing that follows from it" status_down_at_school
ok "status: nothing answers at the address, says where to look" status_closed
ok "status: the server has just started, says to wait" status_starting
ok "status: a site set up by hand, checks YATO's own port" status_by_hand
ok "status: little disk space, warns" status_disk
ok "status: a newer version is out, says how to get it" status_newer
ok "status: on a terminal, names what it waits for" status_waits
odd_folder() { # people paste the commands that it shows
  new_case odd-folder
  running_site 1.2.3
  mv "$c/opt" "$c/it's my site"
  ln -s "$c/it's my site/yato/docker/yato.sh" "$c/bin/yato"
  yato help > "$c/said" && said "| sh -s -- --dir '$c/it'\\''s my site'" || return 1
  : > "$c/containers"
  trouble "The site isn't running. Start it with:" || return 1
  shown=$(sed -n 's/^ *sudo sh //p' "$c/said")
  eval "set -- $shown"
  [ $# = 1 ] && [ "$1" = "$c/it's my site/yato/docker/prod.sh" ]
}
moved_opt() { # /opt itself leads to another disk
  new_case moved-opt
  running_site 1.2.3
  mv "$c/opt" "$c/disk"
  ln -s "$c/disk" "$c/opt"
  ln -s "$c/opt/yato/docker/yato.sh" "$c/bin/yato"
  echo 'Up 31 seconds (unhealthy)' > "$c/status-web"
  echo nobody > "$c/own-port"
  trouble 'What it says: yato logs web'
}

ok "status: YATO's folder has odd characters, the commands to paste still work" odd_folder
ok "status: YATO's folder is behind a link, the command is still called yato" moved_opt
ok "status: the site is stopped, says how to start it" status_stopped
ok "status: Docker is stopped, says how to start it" status_docker_stopped
ok "status: the programs it starts, get no input" status_no_input
ok "status: an install that was stopped, says how to go on" status_unfinished
ok "status: no site here, says so" status_nothing

# -------------------------------------------------------------------------------- logs
logs_all() {
  new_case logs-all
  running_site 1.2.3
  yato logs && grep -q "^docker compose -f $c/opt/yato/compose.prod.yaml --env-file $c/opt/yato/.env.production logs --tail 200$" "$c/calls"
}
logs_follow() {
  new_case logs-follow
  running_site 1.2.3
  yato logs -f judge && grep -q ' logs --tail 200 --follow judge$' "$c/calls" &&
    yato logs web -f && grep -q ' logs --tail 200 --follow web$' "$c/calls"
}
logs_keep_terminal() { # else the sudo of Ubuntu 26.04 passes a Ctrl-C to only one of Docker's programs
  new_case logs-terminal
  typed_yato logs -f && grep -q ' logs --tail 200 --follow$' "$c/keyboard"
}
logs_unknown() {
  new_case logs-unknown
  running_site 1.2.3
  yato logs database
}

ok "logs: without a service, show all of them" logs_all
ok "logs: a service and -f, reach Compose" logs_follow
ok "logs: on a terminal, leave it to Compose" logs_keep_terminal
refused "logs: a service that doesn't exist, lists the real ones" \
  "The site has no part called database. Choose api, web, judge, caddy, postgres or rabbitmq." logs_unknown

# -------------------------------------------------------------------------------- yato
yato_alone() {
  new_case yato-alone
  installed_site 1.2.3
  yato > "$c/said" 2>&1 && said 'yato <command>' 'status is everything working?' 'logs [service]' "$(installer_line)" &&
    yato help | diff "$c/said" - && yato --help | diff "$c/said" - &&
    ! grep -q '^sudo\|^docker' "$c/calls"
}
yato_unknown() {
  new_case yato-unknown
  installed_site 1.2.3
  yato upgrade
}
usual_folder() {
  new_case usual-folder
  part line <<'PART'
install_dir=/opt/yato
installer_line
PART
  [ "$(part_plain line)" = "$one_liner" ]
}
only_this_release() { # what the next one brings isn't promised here
  new_case only-this-release
  installed_site 1.2.3
  yato help > "$c/said"
  said 'yato <command>' && unsaid backup && unsaid restore && unsaid reset-password
}
yato_linked() { # the installer makes the command, and it finds its site
  new_case linked
  quiet > "$c/said" 2>&1 || return 1
  [ "$(readlink "$c/bin/yato")" = "$c/opt/yato/docker/yato.sh" ] || return 1
  run_with "$c" /nonexistent "$c/bin/yato" status | grep -q 'Test, YATO 1.2.3'
}
yato_moved() { # YATO was installed somewhere else before
  new_case moved
  ln -s /srv/old/yato/docker/yato.sh "$c/bin/yato"
  quiet > "$c/said" 2>&1 && [ "$(readlink "$c/bin/yato")" = "$c/opt/yato/docker/yato.sh" ]
}
yato_of_others() { # another program with that name stays
  new_case of-others
  echo 'not ours' > "$c/bin/yato"
  quiet > "$c/said" 2>&1 && [ "$(cat "$c/bin/yato")" = 'not ours' ] &&
    said "sudo sh $c/opt/yato/docker/yato.sh status" && unsaid ' yato status' || return 1
  new_case link-of-others # many are links, and this one leads nowhere at the moment
  ln -s /opt/other/yato "$c/bin/yato"
  quiet > "$c/said" 2>&1 && [ "$(readlink "$c/bin/yato")" = /opt/other/yato ] &&
    said "sudo sh $c/opt/yato/docker/yato.sh status" && unsaid ' yato status'
}
yato_without_sudo() {
  new_case without-sudo
  running_site 1.2.3
  looks_in=$(without sudo)
  yato status
}
yato_nobody_there() {
  new_case nobody-there
  running_site 1.2.3
  : > "$c/sudo-asks"
  yato status
}
yato_wrong_password() {
  new_case wrong-password
  : > "$c/sudo-asks"
  echo 'sudo: 3 incorrect password attempts' > "$c/sudo-refuses"
  if typed_yato status; then return 1; fi
  showed "✗ sudo didn't give administrator rights. If the password was wrong, run the same command again." &&
    ! final_screen | grep -e install -e 'has changed'
}

ok "yato: called without a command, prints the help" yato_alone
refused "yato: a command that doesn't exist, says so" 'There is no command upgrade.' yato_unknown
ok "yato: the installer's line for the usual folder, has no flags" usual_folder
ok "yato: the help, names nothing this version can't do" only_this_release
ok "yato: after an install, is a command that finds its site" yato_linked
ok "yato: a link from an older place, leads to the new one" yato_moved
ok "yato: another program has the name, keeps it and shows the longer command" yato_of_others
refused "yato: no sudo and not root, says how to become root" \
  'This needs administrator rights, and this server has no sudo. Become root with `su -`' yato_without_sudo
refused "yato: a password is needed and nobody is there, says so" \
  'This needs administrator rights, and nobody is here to type a password.' yato_nobody_there
ok "yato: sudo refuses, says what it can be and nothing about installing" yato_wrong_password

done_testing
