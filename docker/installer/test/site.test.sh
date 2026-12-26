#!/bin/sh
# The last screen.
set -eu
. "$(dirname "$0")/harness.sh"

# -------------------------------------------------------------------------- finish
finish_internal() {
  new_case finish-internal
  out=$(quiet 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'http://192.168.10.5/yato-ca.crt' &&
    printf '%s\n' "$out" | grep -qF 'Group Policy' &&
    printf '%s\n' "$out" | grep -qF 'macOS' &&
    printf '%s\n' "$out" | grep -qF 'Linux'
}

finish_owner_settings() {
  new_case finish-owner
  out=$(quiet 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'the first account becomes the site owner' &&
    printf '%s\n' "$out" | grep -qF "$c/opt/yato/.env.production"
}

finish_lab_check() {
  new_case finish-lab
  out=$(install --yes --site-name Test --access lan --domain judge.example.edu.tw --tls internal 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'nslookup judge.example.edu.tw'
}

finish_proxy_warning() {
  new_case finish-proxy
  out=$(install --yes --site-name Test --access lan --tls proxy --proxy-address 10.0.0.2 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF '3000' &&
    printf '%s\n' "$out" | grep -qF 'reachable from every network'
}

ok "finish: internal, explains the CA certificate" finish_internal
ok "finish: every mode, says who becomes the owner and where the settings are" finish_owner_settings
ok "finish: lan with a name, repeats the lab-machine check" finish_lab_check
ok "finish: proxy on another machine, warns the port is open" finish_proxy_warning

exit "$failed"
