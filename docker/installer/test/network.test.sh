#!/bin/sh
# Who may issue a certificate for a name.
set -eu
. "$(dirname "$0")/harness.sh"

# --------------------------------------------------------------------------- downloads
goes_quiet() { # with the real curl: a server that takes the request and then says nothing
  new_case goes-quiet
  openssl s_server -accept 127.0.0.1:0 -nocert > "$c/server" 2>&1 < /dev/null &
  server=$!
  soon grep -q '^ACCEPT ' "$c/server" || return 1
  kill -STOP "$server" # connections still arrive, and nobody answers them
  began=$(date +%s)
  ( . "$tmp/lib.sh"; PATH=/usr/bin:/bin; fetch 30 "http://$(sed -n 's/^ACCEPT //p' "$c/server")/" ); st=$?
  took=$(($(date +%s) - began))
  kill -KILL "$server"
  wait "$server" 2> /dev/null
  [ "$st" = 1 ] && [ "$took" -lt 20 ] || { echo "returned $st after $took s"; return 1; }
}
ok "download: a server that goes quiet, is given up long before the limit" goes_quiet

# --------------------------------------------------------------------------- CAA
caa_call() { # caa_call <domain> <issuer> [own]: caa_allows with this case's records, in the public DNS or this server's own
  (
    PATH=${looks_in:-$fake:/usr/bin:/bin}
    CASE=$c
    CALLS=$c/calls
    YATO_DOH=https://doh.test/dns-query
    export PATH CASE CALLS YATO_DOH
    . "$tmp/lib.sh"
    own_dns_only=${3:-}
    caa_allows "$1" "$2"
  )
}

caa_parent_refused() {
  new_case caa-parent
  caa_fixture "$c" school.edu.tw '"0 issue \"digicert.com\""'
  if out=$(caa_call judge.cs.school.edu.tw letsencrypt.org); then return 1; fi
  [ "$out" = "school.edu.tw digicert.com" ]
}

caa_hex_refused() {
  new_case caa-hex
  caa_fixture "$c" school.edu.tw '"\\# 19 00 05 69 73 73 75 65 64 69 67 69 63 65 72 74 2e 63 6f 6d"'
  if out=$(caa_call judge.cs.school.edu.tw letsencrypt.org); then return 1; fi
  [ "$out" = "school.edu.tw digicert.com" ]
}

caa_none() {
  new_case caa-none
  caa_call judge.example.edu.tw letsencrypt.org
}

caa_self_allows() {
  new_case caa-self
  caa_fixture "$c" judge.example.edu.tw '"0 issue \"letsencrypt.org; validationmethods=dns-01\""'
  caa_call judge.example.edu.tw letsencrypt.org
}

ok "caa: a parent's record forbids Let's Encrypt, names it" caa_parent_refused
ok "caa: the same record in RFC 3597 hex, is read the same" caa_hex_refused
caa_issuewild_ignored() {
  new_case caa-wild
  mkdir -p "$c/doh"
  printf '%s\n' '{"Status":0,"Answer":[{"name":"judge.example.edu.tw.","type":257,"TTL":300,"data":"0 issue \"digicert.com\""},{"name":"judge.example.edu.tw.","type":257,"TTL":300,"data":"0 issuewild \"letsencrypt.org\""}]}' \
    > "$c/doh/judge.example.edu.tw.CAA.json"
  # issuewild covers wildcard certificates only; this one is not.
  if out=$(caa_call judge.example.edu.tw letsencrypt.org); then return 1; fi
  case $out in *digicert.com*) ;; *) return 1 ;; esac
}

caa_issuewild_only() {
  new_case caa-wild-only
  caa_fixture "$c" judge.example.edu.tw '"0 issuewild \"digicert.com\""'
  # With no issue record, any authority may issue a certificate for the name itself.
  caa_call judge.example.edu.tw letsencrypt.org
}

# Where the public DNS is blocked, this server's own knows the records too.
caa_own_dns() {
  new_case caa-own-dns
  echo 'school.edu.tw CAA 0 issue "digicert.com; cansignhttpexchanges=yes"' > "$c/records"
  if out=$(caa_call judge.cs.school.edu.tw letsencrypt.org own); then return 1; fi
  [ "$out" = "school.edu.tw digicert.com" ] || return 1
  echo 'school.edu.tw CAA 0 issue "letsencrypt.org"' >> "$c/records"
  caa_call judge.cs.school.edu.tw letsencrypt.org own
}
caa_nobody_knows() { # a server without `host`, or a DNS that stays silent: asked once, not for every part of the name
  new_case caa-nobody-knows
  looks_in=$(without host)
  caa_call judge.cs.school.edu.tw letsencrypt.org own || return 1
  looks_in=
  : > "$c/dns-silent"
  caa_call judge.cs.school.edu.tw letsencrypt.org own && [ "$(grep -c '^host ' "$c/calls")" = 1 ]
}
caa_silent_later() { # the public DNS answered for the address, and then stopped
  new_case caa-silent-later
  echo doh.test > "$c/silent"
  caa_call judge.cs.school.edu.tw letsencrypt.org && [ "$(grep -c '^curl ' "$c/calls")" = 1 ]
}

ok "caa: no record anywhere, allows any authority" caa_none
ok "caa: a parent's record in this server's own DNS, names it" caa_own_dns
ok "caa: nobody can say, allows it without asking again and again" caa_nobody_knows
ok "caa: the public DNS stops answering, isn't asked again and again" caa_silent_later
ok "caa: issuewild does not allow a non-wildcard certificate" caa_issuewild_ignored
ok "caa: only issuewild records, still allow a non-wildcard certificate" caa_issuewild_only
ok "caa: allowed on the name itself, allows it" caa_self_allows

exit "$failed"
