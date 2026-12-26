#!/bin/sh
# Who may issue a certificate for a name.
set -eu
. "$(dirname "$0")/harness.sh"

# --------------------------------------------------------------------------- CAA
caa_call() { # caa_call <domain> <issuer>: caa_allows with this case's DoH fixtures
  (
    PATH=$tmp/bin:/usr/bin:/bin
    CASE=$c
    YATO_DOH=https://doh.test/dns-query
    export PATH CASE YATO_DOH
    . "$tmp/lib.sh"
    caa_allows "$@"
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

ok "caa: no record anywhere, allows any authority" caa_none
ok "caa: issuewild does not allow a non-wildcard certificate" caa_issuewild_ignored
ok "caa: only issuewild records, still allow a non-wildcard certificate" caa_issuewild_only
ok "caa: allowed on the name itself, allows it" caa_self_allows

exit "$failed"
