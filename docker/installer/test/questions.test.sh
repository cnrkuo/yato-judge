#!/bin/sh
# The questions and their flags.
set -eu
. "$(dirname "$0")/harness.sh"

# ------------------------------------------------------------------------ prompts
no_terminal_refused() {
  new_case no-terminal
  run_at "$c" --dir "$c/opt" --bundle "$bundle" --access lan --tls internal
}

yes_takes_defaults() {
  new_case yes-defaults
  install --yes --access lan --tls internal &&
    grep -qx 'SITE_NAME="YATO Judge"' "$c/opt/yato/.env.production"
}

refused "prompts: no terminal, names the flag" "pass --site-name" no_terminal_refused
ok "prompts: --yes, takes the defaults" yes_takes_defaults

# ----------------------------------------------------------------------- TLS choices
tls_caa_refused() {
  new_case tls-caa
  caa_fixture "$c" school.edu.tw '"0 issue \"digicert.com\""'
  run_at "$c" --dir "$c/opt" --bundle "$bundle" --yes --site-name Test --access both \
    --domain judge.cs.school.edu.tw --tls auto
}

internal_internet_refused() {
  new_case tls-internal
  run_at "$c" --dir "$c/opt" --bundle "$bundle" --yes --site-name Test --access both \
    --domain judge.example.edu.tw --tls internal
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

proxy_local() {
  new_case proxy-local
  install --yes --site-name Test --access lan --tls proxy --proxy-address 127.0.0.1 &&
    grep -qx 'WEB_BIND="127.0.0.1"' "$c/opt/yato/.env.production" &&
    ! grep -q '^TRUSTED_PROXIES=' "$c/opt/yato/.env.production"
}

# A stty that records its use, so the test can see echo go off and come back.
cat > "$tmp/bin/stty" <<'STUB'
#!/bin/sh
echo "stty $*" >> "$CALLS"
STUB
chmod +x "$tmp/bin/stty"

eab_prompt_hides_typing() {
  new_case eab-hide
  printf 's3cret\n' > "$c/tty"
  # The fake terminal is a file read afresh each time, so the HMAC is the only prompt.
  install --site-name Test --access internet --domain judge.example.edu.tw --tls auto \
    --acme-ca https://acme.test/directory --eab-kid kid1 < /dev/null > /dev/null 2>&1 || return 1
  grep -qx 'YATO_EAB_HMAC="s3cret"' "$c/opt/yato/.env.production" &&
    off=$(grep -n '^stty -echo' "$c/calls" | cut -d: -f1 | head -1) &&
    on=$(grep -n '^stty echo' "$c/calls" | cut -d: -f1 | head -1) &&
    [ "$off" -lt "$on" ]
}

public_lookup_down_asks() {
  new_case lookup-down
  : > "$c/curl-fails"
  printf '198.51.100.9\n' > "$c/tty"
  mkdir -p "$c/srv/tls"
  : > "$c/srv/tls/a.crt"
  : > "$c/srv/tls/a.key"
  # The fake terminal is a file read afresh each time, so the public address is the only prompt.
  install --site-name Test --access internet --lan-address 10.0.0.5 --domain judge.example.edu.tw \
    --tls files --cert "$c/srv/tls/a.crt" --key "$c/srv/tls/a.key" < /dev/null > /dev/null 2>&1 &&
    grep -qx 'YATO_PUBLIC_ADDRESS="198.51.100.9"' "$c/opt/yato/.env.production"
}

eab_key() {
  new_case eab
  export YATO_EAB_HMAC=s3cret
  if install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls auto \
    --acme-ca https://acme.test/directory --eab-kid kid1; then st=0; else st=1; fi
  unset YATO_EAB_HMAC
  [ "$st" = 0 ] &&
    grep -qF '{env.YATO_EAB_HMAC}' "$c/opt/yato/caddy/Caddyfile" &&
    ! grep -qF 's3cret' "$c/opt/yato/caddy/Caddyfile" &&
    grep -qx 'YATO_EAB_HMAC="s3cret"' "$c/opt/yato/.env.production"
}

eab_empty_answer() {
  new_case eab-empty
  # The name resolves already, so the HMAC is the only prompt.
  printf '{"Status":0,"Answer":[{"name":"judge.example.edu.tw.","type":1,"TTL":60,"data":"203.0.113.7"}]}\n' \
    > "$c/doh/judge.example.edu.tw.A.json"
  on_terminal '\ns3cret\n' --site-name Test --access internet --domain judge.example.edu.tw --tls auto \
    --public-address 203.0.113.7 --lan-address 192.168.10.5 --acme-ca https://acme.test/directory --eab-kid kid1 &&
    grep -qx 'YATO_EAB_HMAC="s3cret"' "$c/opt/yato/.env.production"
}

refused_with "tls: auto with Let's Encrypt under that CAA, offers the ways out" tls_caa_refused \
  "digicert.com" "school.edu.tw" "--acme-ca" "--tls files"
refused "tls: internal for internet, is lan only" "--tls internal" internal_internet_refused
ok "tls: lan without a domain, uses the LAN address" lan_uses_address
ok "tls: proxy on another machine, publishes the site to it" proxy_remote
ok "tls: proxy on this machine, keeps loopback" proxy_local
ok "tls: an EAB key, never reaches the Caddyfile" eab_key
ok "address: the public lookup is down, asks for it instead" public_lookup_down_asks
ok "tls: the EAB HMAC prompt, does not echo the typing" eab_prompt_hides_typing
ok "tls: an empty EAB HMAC, is asked for again" eab_empty_answer

# ------------------------------------------------------------------ DNS instructions
dns_both() {
  new_case dns-both
  out=$(install --yes --site-name Test --access both --domain judge.example.edu.tw --tls auto 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'judge.example.edu.tw A 203.0.113.7' &&
    printf '%s\n' "$out" | grep -qF 'judge.example.edu.tw A 192.168.10.5' &&
    printf '%s\n' "$out" | grep -qF 'nslookup judge.example.edu.tw'
}

dns_forwarding() {
  new_case dns-forwarding
  out=$(install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls auto 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF '80' &&
    printf '%s\n' "$out" | grep -qF '443' &&
    printf '%s\n' "$out" | grep -qF '192.168.10.5'
}

dns_ipv6() {
  new_case dns-ipv6
  echo '2: eth0    inet6 2001:db8::5/64 scope global' > "$c/ip6"
  out=$(install --yes --site-name Test --access internet --domain judge.example.edu.tw --tls auto 2>&1) || return 1
  printf '%s\n' "$out" | grep -qF 'judge.example.edu.tw AAAA 2001:db8::5'
}

dns_waits() {
  new_case dns-wait
  : > "$c/tty"
  printf '{"Status":0}\n{"Status":0,"Answer":[{"name":"judge.example.edu.tw.","type":1,"TTL":60,"data":"203.0.113.7"}]}\n' \
    > "$c/doh/judge.example.edu.tw.A.queue"
  install --site-name Test --access internet --domain judge.example.edu.tw \
    --public-address 203.0.113.7 --lan-address 192.168.10.5 --tls auto &&
    [ "$(grep -c 'type=A' "$c/calls")" -ge 2 ]
}

dns_skip() {
  new_case dns-skip
  install --yes --site-name Test --access internet --domain judge.example.edu.tw \
    --public-address 203.0.113.7 --lan-address 192.168.10.5 --tls auto &&
    ! grep -q '^sleep' "$c/calls"
}

ok "dns: both, prints the public and school records" dns_both
ok "dns: public address on no interface, explains port forwarding" dns_forwarding
ok "dns: public IPv6, adds an AAAA record" dns_ipv6
ok "dns: waits until the name answers the public address" dns_waits
ok "dns: --yes, skips the wait" dns_skip

# Every answer comes from a flag, so only the wait reads the terminal.
unresolved() { "$@" --site-name Test --access internet --domain judge.example.edu.tw \
  --public-address 203.0.113.7 --lan-address 192.168.10.5 --tls proxy --proxy-address 127.0.0.1; }

dns_enter() {
  new_case dns-enter
  unresolved on_terminal '\n'
}

dns_no_terminal() {
  new_case dns-no-terminal
  unresolved without_terminal
}

ok "dns: Enter on a terminal, skips the wait" dns_enter
ok "dns: no terminal to press Enter on, does not wait" dns_no_terminal

exit "$failed"
