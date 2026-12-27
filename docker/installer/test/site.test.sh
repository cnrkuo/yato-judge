#!/bin/sh
# The check at the end of an install, and the last screen.
set -eu
. "$(dirname "$0")/harness.sh"

ends_with() { last_of "$c/said" | diff - "$c/want"; } # against the whole screen in $c/want
run() { "$@" > "$c/said" 2>&1 || { cat "$c/said"; return 1; }; } # run <command…>: it returns 0
owned() ( export YATO_OWNER_PASSWORD=s3cret-1; "$@" --owner-username mrchen --owner-email mrchen@school.edu )
school() { owned install --yes --site-name 'Lab Judge' --access lan "$@"; }
internet() { owned install --yes --site-name 'Lab Judge' --access internet --domain judge.school.edu "$@"; }
tries() { grep -c '^curl.* https://judge.school.edu/$' "$c/calls" || true; } # each asks twice
guide=https://github.com/cnrkuo/yato-judge/blob/v1.2.3/docs/getting-started.md
installer_line() { echo "curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh -s -- --dir $c/opt"; }

# ------------------------------------------------------------------------------ ready
says_ready() {
  new_case ready
  run school || return 1
  cat > "$c/want" <<WANT
  ✓ Site, certificate and judge work        0 s

Lab Judge is ready.

  Address   https://192.168.10.5
  Sign in   as mrchen

Each lab computer shows a warning until it trusts this site. On each one, open
http://192.168.10.5/trust and follow the two steps there.

Later, on this server:
  yato status   is everything working?
  yato help     everything else

What to do next: writing the first problem and adding students
$guide
WANT
  ends_with
}
ready_on_the_internet() { # Let's Encrypt takes a moment
  new_case ready-internet
  public_dns judge.school.edu A 203.0.113.7
  echo opens-later > "$c/visit"
  run internet && said '✓ Site, certificate and judge work' 'Lab Judge is ready. Address https://judge.school.edu' &&
    unsaid /trust
}
ready_after_upgrade() { # no first steps for a site people have been using
  new_case ready-upgrade
  running_site 1.2.0
  run install --yes || return 1
  cat > "$c/want" <<'WANT'
  ✓ Site, certificate and judge work        0 s

Test is ready, now with YATO 1.2.3.

  Address   https://192.168.10.5

Later, on this server:
  yato status   is everything working?
  yato help     everything else
WANT
  ends_with
}
trust_after_change() { # the certificate wasn't made here before
  new_case trust-after-change
  running_site 1.2.3 YATO_TLS=proxy
  run install --yes --tls internal && said 'Test is ready.' 'open http://192.168.10.5/trust' && unsaid 'now with'
}
trusted_already() { # the address is another one, but the certificate comes from the same authority
  new_case trusted-already
  running_site 1.2.3 YATO_LAN_ADDRESS=192.168.10.9
  run install --yes --lan-address 192.168.10.5 &&
    said 'Lab computers that already trust this site need nothing new. On any other, open http://192.168.10.5/trust and follow the two steps there.' &&
    unsaid 'Each lab computer'
}
nobody_yet() {
  new_case nobody-yet
  run quiet && said 'Test is ready.' \
    '! Nobody has an account yet, and whoever registers first owns the site. Register now: https://192.168.10.5/register' &&
    unsaid 'Sign in'
}

ok "end: everything works, says ready with address and owner" says_ready
ok "end: Let's Encrypt takes a moment, waits for it" ready_on_the_internet
ok "end: after an upgrade, says ready and leaves the first steps out" ready_after_upgrade
ok "end: the certificate is made here from now on, points at the page for lab computers" trust_after_change
ok "end: another address, spares the lab computers that trust the site" trusted_already
ok "end: nobody has an account, says to register now" nobody_yet

# -------------------------------------------------------------------- the name's records
not_yet() { # it doesn't wait for a certificate that can't come
  new_case not-yet
  public_dns judge.school.edu A 104.21.5.5
  echo no-certificate > "$c/visit"
  run internet || return 1
  cat > "$c/want" <<'WANT'
  ! Only the address doesn't work yet       0 s

YATO is installed, but judge.school.edu doesn't lead here yet.

  It needs this DNS record:   judge.school.edu   A   203.0.113.7
  Today the name answers:     104.21.5.5

Change the record where the domain is managed. If that is Cloudflare, also set
the record to "DNS only". Then check again with:
  yato status
WANT
  ends_with && [ "$(tries)" -le 2 ]
}
no_record_yet() {
  new_case no-record
  public_dns judge.school.edu A
  echo no-certificate > "$c/visit"
  run internet && said "judge.school.edu doesn't lead here yet" 'judge.school.edu A 203.0.113.7' \
    'Add the record where the domain is managed.' && unsaid 'Today'
}
not_its_address() { # it was warned about before Enter, and nothing passes visitors on
  new_case not-its-address
  echo nobody > "$c/at-192.168.10.9"
  run school --lan-address 192.168.10.9 || return 1
  cat > "$c/want" <<WANT
  ! Only the address doesn't work yet       0 s

YATO is installed, but this server doesn't have the address 192.168.10.9.

It has 192.168.10.5. Unless something passes visitors on to it, lab computers
can't open the site.

Ask whoever runs the network to always give it 192.168.10.9. Or run the
installer again and type 3 to change the address:
  curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh -s -- --dir $c/opt
Then check again with:
  yato status
WANT
  ends_with
}
also_elsewhere() {
  new_case also-elsewhere
  public_dns judge.school.edu A 203.0.113.7
  public_dns judge.school.edu AAAA 2001:db8::5
  run internet && said 'YATO is installed, but judge.school.edu also leads to another server.' \
    'Some visitors end up there. Remove this record where the domain is managed:' 'judge.school.edu AAAA 2001:db8::5' \
    'Then check again with: yato status' && unsaid 'is ready' || return 1
  new_case also-two
  public_dns judge.school.edu A 203.0.113.7 104.21.5.5
  public_dns judge.school.edu AAAA 2001:db8::5
  run internet && said 'Remove these records where the domain is managed:' \
    'judge.school.edu A 104.21.5.5 judge.school.edu AAAA 2001:db8::5' && unsaid 'A 203.0.113.7'
}
not_yet_and_nobody() {
  new_case not-yet-nobody
  public_dns judge.school.edu A 104.21.5.5
  run install --yes --access internet --domain judge.school.edu &&
    said 'Register as soon as the site opens: https://judge.school.edu/register'
}
school_record() {
  new_case school-record
  run school --domain judge.school.edu || return 1
  cat > "$c/want" <<'WANT'
  ! Site and judge work, address unsure     0 s

YATO is installed, but this server can't find judge.school.edu in the DNS.

  The school's DNS needs this record:   judge.school.edu   A   192.168.10.5

When it is there, `nslookup judge.school.edu` on a lab computer must answer
192.168.10.5. Then check again with:
  yato status
WANT
  ends_with
}
school_elsewhere() { # the public name, which leads to the router
  new_case school-elsewhere
  echo 'judge.school.edu 203.0.113.9' > "$c/hosts"
  run school --domain judge.school.edu && said "judge.school.edu doesn't lead here yet" \
    "The school's DNS needs this record: judge.school.edu A 192.168.10.5" 'Today the name answers: 203.0.113.9' \
    '`nslookup judge.school.edu` on a lab computer must answer 192.168.10.5'
}
router_in_front() { # the school's DNS leads to it, and it passes everything on
  new_case router-in-front
  echo 'judge.school.edu 10.9.9.9' > "$c/hosts"
  run school --domain judge.school.edu --lan-address 10.9.9.9 && said 'Lab Judge is ready.' &&
    unsaid "doesn't lead here"
}
school_name_ready() {
  new_case school-name
  echo 'judge.school.edu 192.168.10.5' > "$c/hosts"
  run school --domain judge.school.edu &&
    said 'Lab Judge is ready.' 'https://judge.school.edu' 'open http://judge.school.edu/trust'
}
both_record() { # ready, and lab computers need one record more
  new_case both-record
  public_dns judge.school.edu A 203.0.113.7
  run owned install --yes --site-name 'Lab Judge' --access both --domain judge.school.edu &&
    said 'Lab Judge is ready.' "Lab computers need one more record, in the school's own DNS:" \
      'judge.school.edu A 192.168.10.5' '`nslookup judge.school.edu` on one of them must answer 192.168.10.5' \
      "accounts can't be tied to them" || return 1
  echo 'judge.school.edu 192.168.10.5' > "$c/hosts"
  run install --yes && unsaid 'one more record'
}
inside_record() { # the same, where the school blocks the public DNS
  new_case inside-record
  echo doh.test > "$c/silent"
  echo 'judge.school.edu 192.168.10.5' > "$c/hosts"
  run owned install --yes --site-name 'Lab Judge' --access both --domain judge.school.edu &&
    said 'Lab Judge is ready.' && unsaid "doesn't lead here"
}

ok "end: the name leads elsewhere, does not say ready and exits 0" not_yet
ok "end: the name has no record, says to add it" no_record_yet
ok "end: this server doesn't have the address, says who can help" not_its_address
ok "end: another record leads elsewhere, says to remove it" also_elsewhere
ok "end: not open yet and nobody has an account, says to register then" not_yet_and_nobody
ok "end: a name in the school's DNS, gives the record and the check" school_record
ok "end: the school's DNS leads elsewhere, says where" school_elsewhere
ok "end: the school's DNS leads here, says ready" school_name_ready
ok "end: the school's DNS leads to the router in front, says ready" router_in_front
ok "end: used from both sides, lab computers get their own record" both_record
ok "end: only the school's DNS answers, and leads here, says ready" inside_record

# ---------------------------------------------------------------- Let's Encrypt refuses
refuses() { # refuses <seconds from now> <what it says>: a line of Caddy 2.11's log
  printf '{"level":"error","ts":%s.6357284,"logger":"tls.obtain","msg":"could not get certificate from issuer","identifier":"judge.school.edu","issuer":"acme-v02.api.letsencrypt.org-directory","error":"%s"}\n' \
    "$(($(date +%s) + $1))" "$2"
}
token=dGhpcyBpcyBhIHRva2VuIG9mIDQzIGNoYXJhY3RlcnMhIQ
refused_because() { # refused_because <case> <what it says> <message…>
  new_case "refused-$1"
  public_dns judge.school.edu A 203.0.113.7
  echo no-certificate > "$c/visit"
  refuses 60 "$2" > "$c/log-caddy"; shift 2
  run internet && said '! Only the certificate is missing' "YATO is installed, but Let's Encrypt gave the site no certificate yet." "$@" \
    'check again with: yato status' && unsaid 'is ready' "$token" && [ "$(tries)" -le 2 ]
}
refusals() {
  refused_because connection \
    "HTTP 400 urn:ietf:params:acme:error:connection - 203.0.113.7: Fetching http://judge.school.edu/.well-known/acme-challenge/$token: Timeout during connect (likely firewall problem)" \
    'It says: "203.0.113.7: Fetching http://judge.school.edu: Timeout during connect (likely firewall problem)"' \
    "It can't reach this server. Ports 80 and 443 must be open from the internet." \
    'Behind a router, forward both to 192.168.10.5.' || return 1
  refused_because dns \
    'HTTP 400 urn:ietf:params:acme:error:dns - DNS problem: NXDOMAIN looking up A for judge.school.edu - check that a DNS record exists for this domain; DNS problem: NXDOMAIN looking up AAAA for judge.school.edu - check that a DNS record exists for this domain' \
    'NXDOMAIN looking up A for judge.school.edu' 'A new DNS record can take an hour to arrive everywhere.' || return 1
  refused_because unauthorized \
    "HTTP 403 urn:ietf:params:acme:error:unauthorized - 2001:db8::5: Invalid response from http://judge.school.edu/.well-known/acme-challenge/$token: 404" \
    '"2001:db8::5: Invalid response from http://judge.school.edu: 404"' 'Another server answered in place of this one.' \
    'set the record to "DNS only"' || return 1
  refused_because limit \
    'HTTP 429 urn:ietf:params:acme:error:rateLimited - too many failed authorizations (5) for \"judge.school.edu\" in the last 1h0m0s, retry after 2026-12-26 10:04:37 UTC: see https://letsencrypt.org/docs/rate-limits/#authorization-failures-per-hostname-per-account' \
    'too many failed authorizations (5) for "judge.school.edu" in the last 1h0m0s, retry after 2026-12-26 10:04:37 UTC"' \
    'The site asks again by itself after that time.' || return 1
  refused_because caa 'HTTP 403 urn:ietf:params:acme:error:caa - CAA record for school.edu prevents issuance' \
    'CAA record for school.edu prevents issuance' 'The domain only allows other authorities.' || return 1
  refused_because other '[judge.school.edu] creating new order: performing request: dial tcp: i/o timeout' \
    'creating new order: performing request: dial tcp: i/o timeout' 'yato logs caddy'
}
refused_before() { # what it said before this run started Caddy counts no more
  new_case refused-before
  public_dns judge.school.edu A 203.0.113.7
  refuses -600 'HTTP 400 urn:ietf:params:acme:error:connection - 203.0.113.7: Connection refused' > "$c/log-caddy"
  echo opens-later > "$c/visit"
  run internet && said 'Lab Judge is ready.'
}
no_answer_yet() {
  new_case no-answer
  public_dns judge.school.edu A 203.0.113.7
  echo no-certificate > "$c/visit"
  run internet && said "the certificate from Let's Encrypt isn't here yet" 'The site keeps asking by itself.' \
    'check again with: yato status' && [ "$(tries)" -ge 120 ] &&
    [ "$(grep -c 'Waiting for the certificate' "$c/said")" = 1 ]
}

ok "end: Let's Encrypt refuses, shows its sentence and the fix" refusals
ok "end: a refusal from before this run, still waits" refused_before
ok "end: Let's Encrypt says nothing, stops waiting after a minute" no_answer_yet

# ------------------------------------------------------- a certificate from somewhere else
own_files() { owned install --yes --site-name 'Lab Judge' --tls files --cert "$c/$1.crt" --key "$c/$1.key" "$2" "$3" "$4" "$5"; }
unknown_authority() { # browsers in the lab may well know it
  new_case unknown-authority
  certificates_in "$c"
  cp "$c/judge.crt" "$c/served.crt"
  echo unknown-authority > "$c/visit"
  echo 'judge.school.edu 192.168.10.5' > "$c/hosts"
  run own_files judge --access lan --domain judge.school.edu && said 'Lab Judge is ready.' \
    "This server doesn't know who signed the certificate. Open the address on a lab computer to see whether a warning shows."
}
browsers_refuse() { # its authority is unknown too, which is all that curl says
  new_case browsers-refuse
  certificates_in "$c"
  running_site 1.2.0 YATO_DOMAIN=judge.school.edu YATO_TLS=files "YATO_CERT=$c/old.crt" "YATO_KEY=$c/old.key"
  cp "$c/old.crt" "$c/served.crt"
  echo unknown-authority > "$c/visit"
  echo 'judge.school.edu 192.168.10.5' > "$c/hosts"
  run install --yes && said "! Only the certificate doesn't work" "YATO is installed, but browsers refuse the site's certificate." \
    'This certificate expired on' "Put a new one at $c/old.crt. The site notices within a minute." && unsaid 'is ready'
}
open_to_the_internet() { # only Let's Encrypt proves that visitors get here
  new_case from-the-internet
  certificates_in "$c"
  public_dns judge.school.edu A 203.0.113.7
  run own_files judge --access internet --domain judge.school.edu && said 'Lab Judge is ready.' \
    "This server can't check whether the internet reaches it. Open the address on a phone, with Wi-Fi off."
}

ok "end: an authority this server doesn't know, says ready and to look" unknown_authority
ok "end: the certificate has expired, says so and what to do" browsers_refuse
ok "end: own certificate on the internet, asks to try it on a phone" open_to_the_internet

# ------------------------------------------------------------ another web server in front
behind_nginx() {
  new_case behind-nginx
  public_dns judge.school.edu A 203.0.113.7
  echo other-page > "$c/visit"
  run internet --tls proxy || return 1
  cat > "$c/want" <<WANT
  ! Only the address doesn't work yet       0 s

YATO is installed, but the web server in front doesn't send visitors here yet.

  Visitors open   https://judge.school.edu
  Send them to    http://127.0.0.1:3000

There are settings to copy for nginx and Caddy:
$guide#behind-another-web-server

Then check again with:
  yato status
WANT
  ends_with
}
front_answers_nothing() {
  new_case front-nothing
  public_dns judge.school.edu A 203.0.113.7
  echo no-certificate > "$c/visit"
  run internet --tls proxy && said "the web server in front doesn't send visitors here yet"
}
front_elsewhere() { # on another computer: this server's port is open to all
  new_case front-elsewhere
  echo 'judge.school.edu 10.0.0.2' > "$c/hosts"
  echo other-page > "$c/visit"
  run school --domain judge.school.edu --tls proxy --proxy-address 10.0.0.2 &&
    said "the web server in front doesn't send visitors here yet" 'Send them to http://192.168.10.5:3000' \
      '! Port 3000 on this server is open to everyone who can reach it, even with ufw on.' \
      'Block it in the network for all but that web server.'
}
front_by_hand() { # somebody has closed the port to all but one network
  new_case front-by-hand
  running_site 1.2.3 YATO_TLS=proxy WEB_BIND=172.17.0.1 TRUSTED_PROXIES=gateway
  echo other-page > "$c/visit"
  run install --yes && said 'Send them to http://172.17.0.1:3000' && unsaid 'WEB_BIND' || return 1
  new_case front-shut-out
  running_site 1.2.3 YATO_TLS=proxy WEB_BIND=127.0.0.1 TRUSTED_PROXIES=10.0.0.2
  echo other-page > "$c/visit"
  run install --yes && said 'Send them to http://127.0.0.1:3000' \
    "Only this server itself can open that address. For a web server elsewhere or in a container, set WEB_BIND=0.0.0.0 in $c/opt/yato/.env.production and run the installer again."
}
front_in_docker() { # where 127.0.0.1 is the container itself
  new_case front-in-docker
  public_dns judge.school.edu A 203.0.113.7
  echo '443 npm' > "$c/others"
  echo other-page > "$c/visit"
  run internet --tls proxy && said 'Send them to http://127.0.0.1:3000' \
    "\"npm\" has port 443 and runs in Docker, where that address leads nowhere. Run the installer again, type 4 and write gateway: $(installer_line)" &&
    unsaid WEB_BIND || return 1
  new_case front-in-docker-shut-out # by hand
  running_site 1.2.3 YATO_TLS=proxy WEB_BIND=127.0.0.1 TRUSTED_PROXIES=gateway
  echo '443 npm' > "$c/others"
  echo other-page > "$c/visit"
  run install --yes && said 'Only this server itself can open that address.' && unsaid 'write gateway'
}
# The pages open, but every form is refused.
front_not_believed() { # a header is missing, or it comes from another address
  new_case front-not-believed
  echo 'judge.school.edu 10.0.0.2' > "$c/hosts"
  : > "$c/forms-refused"
  running_site 1.2.3 YATO_DOMAIN=judge.school.edu YATO_TLS=proxy WEB_BIND=0.0.0.0 TRUSTED_PROXIES=10.0.0.2
  run install --yes || return 1
  cat > "$c/want" <<WANT
  ! Only signing in doesn't work yet        0 s

YATO is installed, but nobody can sign in yet.

The web server in front must send YATO the headers Host, X-Forwarded-For and
X-Forwarded-Proto. There are settings to copy for nginx and Caddy:
$guide#behind-another-web-server

YATO believes them only from 10.0.0.2. If that web server comes from another
address, run the installer again and type 4 to change it:
  $(installer_line)
On that web server, \`ip route get 192.168.10.5\` shows the address after src. For
one on this server, type 127.0.0.1, or gateway if it runs in a container.

Then check again with:
  yato status
WANT
  ends_with
}
front_without_headers() { # YATO knows where one on this server comes from
  for here in 127.0.0.1 gateway; do
    new_case front-without-headers
    public_dns judge.school.edu A 203.0.113.7
    : > "$c/forms-refused"
    run internet --tls proxy --proxy-address "$here" && said 'YATO is installed, but nobody can sign in yet.' \
      "The web server in front must send YATO the headers Host, X-Forwarded-For and X-Forwarded-Proto." &&
      unsaid 'YATO believes them' && unsaid 'is ready' || return 1
  done
}
front_unknown_authority() { # its certificate comes from the school's own
  new_case front-unknown-authority
  certificates_in "$c"
  cp "$c/judge.crt" "$c/served.crt"
  echo unknown-authority > "$c/visit"
  echo 'judge.school.edu 10.0.0.2' > "$c/hosts"
  run school --domain judge.school.edu --tls proxy --proxy-address 10.0.0.2 && said 'Lab Judge is ready.' || return 1
  : > "$c/forms-refused"
  run school --domain judge.school.edu --tls proxy --proxy-address 10.0.0.2 && said 'nobody can sign in yet'
}
own_front_tries_nothing() { # what the installer sets up itself, needs no such test
  new_case own-front
  run school && said 'Lab Judge is ready.' && ! grep -q '^curl.*/login' "$c/calls"
}
front_ready() {
  new_case front-ready
  echo 'judge.school.edu 10.0.0.2' > "$c/hosts"
  run school --domain judge.school.edu --tls proxy --proxy-address 10.0.0.2 &&
    said '✓ Site and judge work' 'Lab Judge is ready.' 'Port 3000 on this server is open' && unsaid '/trust' &&
    ! grep -q 'connect-to judge.school.edu' "$c/calls"
}

ok "end: another web server in front, says where it must send visitors" behind_nginx
ok "end: the web server in front has no such site yet, says the same" front_answers_nothing
ok "end: it is on another computer, warns about the open port" front_elsewhere
ok "end: the port was closed by hand, says where it is open" front_by_hand
ok "end: it runs in a container and was not named, says how" front_in_docker
ok "end: YATO refuses forms from the web server in front, says what can be the reason" front_not_believed
ok "end: YATO refuses forms from one on this server, names the headers" front_without_headers
ok "end: its certificate comes from an unknown authority, tries a form too" front_unknown_authority
ok "end: the web server in front sends visitors here, says ready" front_ready
ok "end: no other web server in front, sends no form" own_front_tries_nothing

# --------------------------------------------------------------------- YATO itself fails
judge_silent() {
  new_case judge-silent
  : > "$c/judge-silent"
  quiet
}
site_silent() {
  new_case site-silent
  : > "$c/site-down"
  quiet
}
nobody_there() { # Caddy ended right after it had started
  new_case nobody-there
  echo nobody > "$c/visit"
  quiet
}
nobody_there_yet() {
  new_case nobody-yet
  echo nobody-yet > "$c/visit"
  run quiet && said 'Test is ready.'
}

exits "end: the judge doesn't report in, exits 1" 1 judge_silent
refused "end: the judge doesn't report in, says where to look" \
  "The judge runs, but the site doesn't hear from it. What it says: \`yato logs judge\`" judge_silent
refused "end: YATO doesn't answer, says where to look" \
  "YATO started, but it doesn't answer. What it says: \`yato logs web\`" site_silent
exits "end: nothing answers at the address, exits 1" 1 nobody_there
refused "end: nothing answers at the address, says where to look" \
  "YATO runs, but https://192.168.10.5 doesn't open. What it says: \`yato logs caddy\`" nobody_there
ok "end: the address needs a moment more, waits for it" nobody_there_yet

done_testing
