#!/bin/sh
# Under a line of that screen: what is wrong with the address or the certificate.
set -eu
. "$(dirname "$0")/harness.sh"

owner='--owner-username mrchen --owner-email mrchen@school.edu'
export YATO_OWNER_PASSWORD=s3cret-1
school="--site-name Lab --access lan $owner"
internet="--site-name Lab --access internet --domain judge.school.edu $owner"

# --------------------------------------------------------------- notes about the address
leads_here() {
  new_case leads-here
  echo '2: eth0    inet 203.0.113.7/24 brd 203.0.113.255 scope global eth0' > "$c/ipaddr"
  public_dns judge.school.edu A 203.0.113.7
  look "$internet" "$install_key" '\n' && hid 'DNS record' && hid 'router'
}
leads_elsewhere() {
  new_case leads-elsewhere
  public_dns judge.school.edu A 104.21.5.5 172.67.1.1
  look "$internet" "$install_key" '\n' &&
    showed '! This name leads to 104.21.5.5 and 172.67.1.1, not to this server. It needs this DNS record: judge.school.edu A 203.0.113.7 You can install now and change the record later.' &&
    answered domain=judge.school.edu
}
leads_inside() { # the address this server has on the school network, in the public DNS
  new_case leads-inside
  public_dns judge.school.edu A 192.168.10.5
  look "$internet" "$install_key" '\n' &&
    showed '! This name leads to 192.168.10.5, which only works inside a school network. It needs this DNS record: judge.school.edu A 203.0.113.7'
}
leads_nowhere() {
  new_case leads-nowhere
  look "$internet" "$install_key" '\n' &&
    showed "! This name doesn't lead anywhere yet. It needs this DNS record: judge.school.edu A 203.0.113.7 You can install now and add the record later."
}
no_public_dns() { # a school that blocks it: this server's own DNS is asked instead
  new_case no-public-dns
  echo doh.test > "$c/silent"
  printf 'judge.school.edu 127.0.1.1\njudge.school.edu 104.21.5.5\n' > "$c/hosts"
  look "$internet" "$install_key" '\n' && showed '! This name leads to 104.21.5.5, not to this server.'
}
blocked_dns() { # blocked_dns <case> [<address in this server's own DNS>]
  new_case "$1"
  echo doh.test > "$c/silent"
  [ -z "${2:-}" ] || echo "judge.school.edu $2" > "$c/hosts"
}
inside_record() { # the school's DNS has the record that lab computers need
  blocked_dns inside-record 192.168.10.5
  look "$internet --access both" "$install_key" '\n' && hid 'It needs this DNS record' && hid 'change the record' &&
    showed "- From inside, this name leads here. This server can't look into the public DNS, which needs this record: judge.school.edu A 203.0.113.7" ||
    return 1
  installed_site 1.2.0 YATO_ACCESS=both YATO_DOMAIN=judge.school.edu YATO_LAN_ADDRESS=192.168.10.5 YATO_TLS=auto
  look '' "$upgrade_key" '\n' && hid 'judge.school.edu A'
}
not_found_inside() { # the public DNS may well have it
  blocked_dns not-found-inside
  look "$internet" "$install_key" '\n' && hid "doesn't lead anywhere" &&
    showed "! This server can't find this name in the DNS. It needs this DNS record: judge.school.edu A 203.0.113.7"
}
other_ipv6_inside() {
  blocked_dns other-ipv6-inside 203.0.113.7
  echo 'judge.school.edu AAAA 2001:db8::99' > "$c/records"
  look "$internet" "$install_key" '\n' && showed "! This name also leads to 2001:db8::99, which isn't this server."
}
other_ipv6() {
  new_case other-ipv6
  public_dns judge.school.edu A 203.0.113.7
  public_dns judge.school.edu AAAA 2001:db8::99
  look "$internet" "$install_key" '\n' &&
    showed "! This name also leads to 2001:db8::99, which isn't this server. Remove that record, or some visitors end up there."
}
second_address() {
  new_case second-address
  public_dns judge.school.edu A 203.0.113.7 198.51.100.9
  look "$internet" "$install_key" '\n' && hid 'It needs this DNS record' &&
    showed "! This name also leads to 198.51.100.9, which isn't this server. Remove that record, or some visitors end up there."
}
own_ipv6() {
  new_case own-ipv6
  echo '2: eth0    inet6 2001:db8::5/64 scope global \       valid_lft forever preferred_lft forever' > "$c/ip6"
  public_dns judge.school.edu A 203.0.113.7
  public_dns judge.school.edu AAAA 2001:db8::5
  look "$internet" "$install_key" '\n' && hid 'AAAA'
}
public_ipv6() {
  new_case public-ipv6
  cat > "$c/ip6" <<'IP'
2: eth0    inet6 fd00::5/64 scope global \       valid_lft forever preferred_lft forever
2: eth0    inet6 2001:db8::77/64 scope global temporary dynamic \       valid_lft 600sec preferred_lft 300sec
2: eth0    inet6 2001:db8::5/64 scope global \       valid_lft forever preferred_lft forever
IP
  look "$internet" "$install_key" '\n' && showed 'For visitors with IPv6, this one too: judge.school.edu AAAA 2001:db8::5'
}
private_ipv6() {
  new_case private-ipv6
  echo '2: eth0    inet6 fd00::5/64 scope global \       valid_lft forever preferred_lft forever' > "$c/ip6"
  look "$internet" "$install_key" '\n' && hid 'AAAA' && hid 'fd00'
}
behind_router() {
  new_case behind-router
  public_dns judge.school.edu A 203.0.113.7
  look "$internet" "$install_key" '\n' &&
    showed '! This server is behind a router. Forward ports 80 and 443 on it to 192.168.10.5. At a cloud provider, open both ports in its firewall instead.' || return 1
  installed_site 1.2.0 'YATO_ACCESS="internet"' 'YATO_DOMAIN="judge.school.edu"' 'YATO_TLS="auto"' 'YATO_PUBLIC_ADDRESS="203.0.113.7"'
  look '' "$upgrade_key" '\n' && hid 'behind a router' # it works already
}
moved_house() { # the provider gave the school another address
  new_case moved-house
  installed_site 1.2.0 'YATO_ACCESS="internet"' 'YATO_DOMAIN="judge.school.edu"' 'YATO_TLS="auto"' 'YATO_PUBLIC_ADDRESS="198.51.100.9"'
  public_dns judge.school.edu A 198.51.100.9
  look '' "$upgrade_key" '\n' && hid 'DNS record' && answered public_addr=198.51.100.9 || return 1
  public_dns judge.school.edu A 203.0.113.7
  look '' "$upgrade_key" '\n' && hid 'DNS record' && answered public_addr=203.0.113.7
}
lent_address() {
  new_case lent-address
  echo '2: eth0    inet 192.168.10.5/24 brd 192.168.10.255 scope global dynamic eth0' > "$c/ipaddr"
  look "$school" "$install_key" '\n' &&
    showed '! The router lent this server its address and may change it. Ask whoever runs the network for a fixed one.'
}
not_its_address() {
  new_case not-its-address
  look "$school --lan-address 192.168.10.9" "$install_key" '\n' &&
    showed "! This server doesn't have the address 192.168.10.9. It has 192.168.10.5. If nothing passes visitors on to it, type 3 to change it."
}
school_name_note() {
  new_case school-name-note
  look "$school --domain judge.school.edu" "$install_key" '\n' &&
    showed "! This name doesn't lead here yet. It needs this record in the school's own DNS: judge.school.edu A 192.168.10.5 You can install now and add the record later." || return 1
  echo 'judge.school.edu 192.168.10.5' > "$c/hosts"
  look "$school --domain judge.school.edu" "$install_key" '\n' && hid 'DNS'
}
both_note() {
  new_case both-note
  public_dns judge.school.edu A 203.0.113.7
  look "$internet --access both" "$install_key" '\n' &&
    showed "- Lab computers need the same name in the school's own DNS: judge.school.edu A 192.168.10.5"
}

ok "address: the name leads here, no note" leads_here
ok "address: the name leads elsewhere, says which record it needs and goes on" leads_elsewhere
ok "address: the name leads to the address inside, says that visitors can't use it" leads_inside
ok "address: the name leads nowhere yet, says which record it needs" leads_nowhere
ok "address: no public DNS from here, asks this server's own" no_public_dns
ok "address: no public DNS from here, and the school's leads here, names the record for outside" inside_record
ok "address: no public DNS from here, and the school's doesn't know the name, claims nothing" not_found_inside
ok "address: no public DNS from here, an AAAA record of another server is found too" other_ipv6_inside
ok "address: an AAAA record of another server, says to remove it" other_ipv6
ok "address: a second A record, for another server, says to remove it" second_address
ok "address: an AAAA record of this server, no note" own_ipv6
ok "address: a public IPv6 address, is offered as a second record" public_ipv6
ok "address: an IPv6 address starting with fd, is not offered to the internet" private_ipv6
ok "address: behind a router, says which ports to forward where" behind_router
ok "address: the public one has changed, follows the name" moved_house
ok "address: lent by the router, says to ask for a fixed one" lent_address
ok "address: not one of this server's, says so and goes on" not_its_address
ok "address: a name on the school network, says which record it needs" school_name_note
ok "address: both, lab computers need a record of their own" both_note

# ----------------------------------------------------------------- notes about HTTPS
caa_blocks() {
  new_case caa-blocks
  certificates_in "$c"
  caa_fixture "$c" school.edu '"0 issue \"twca.com.tw\""'
  look "$internet" 'school.edu only allows certificates from twca.com.tw.' '' 'Type 4 to choose another kind.' '' \
    'Type a number to change a line:' '\n' 'Line 4 needs another answer first.' '' 'Type a number' '4\n' \
    'Choose [1]:' '2\n' 'Certificate file' "$c/judge.crt\\n" 'Key file' "$c/judge.key\\n" "$install_key" '\n' &&
    answered tls_mode=files "cert=$c/judge.crt" && hid 'awk:'
}
caa_blocked_dns() { # what the school's firewall blocks doesn't hide the rule
  blocked_dns caa-blocked-dns
  echo 'school.edu CAA 0 issue "twca.com.tw"' > "$c/records"
  install --yes $internet
}
caa_unattended() {
  new_case caa-unattended
  caa_fixture "$c" school.edu '"0 issue \"twca.com.tw\""'
  install --yes $internet
}
certificate_gone() {
  new_case certificate-gone
  installed_site 1.2.0 'YATO_TLS="files"' "YATO_CERT=\"$c/gone.crt\"" "YATO_KEY=\"$c/gone.key\""
  install --yes
}
certificate_old() { # it has run with it so far
  new_case certificate-old
  certificates_in "$c"
  installed_site 1.2.0 'YATO_DOMAIN="judge.school.edu"' 'YATO_TLS="files"' "YATO_CERT=\"$c/old.crt\"" "YATO_KEY=\"$c/old.key\""
  look '' "$upgrade_key" '\n' && showed '! This certificate expired on '
}
certificate_other_address() { # after line 3 changed
  new_case certificate-other-address
  certificates_in "$c"
  look "$internet --tls files --cert $c/judge.crt --key $c/judge.key" "$install_key" '3\n' 'Domain name' 'new.school.org\n' \
    "This certificate isn't for new.school.org." '' 'Type 4 to choose another one.' '' 'Type a number' '3\n' \
    'Domain name' 'judge.school.edu\n' "$install_key" '\n'
}

ok "HTTPS: a rule against Let's Encrypt, stops until line 4 changes" caa_blocks
refused_with "HTTPS: a rule against Let's Encrypt, is found without the public DNS too" caa_blocked_dns \
  "school.edu only allows certificates from twca.com.tw." "Nothing has changed on this server."
refused_with "HTTPS: a rule against Let's Encrypt, unattended, names the ways out" caa_unattended \
  "school.edu only allows certificates from twca.com.tw." "--tls files" "--acme-ca" "Nothing has changed on this server."
refused_with "HTTPS: the certificate file is gone, stops" certificate_gone "✗ There is no file" "--cert and --key" \
  "Nothing has changed on this server."
ok "HTTPS: the certificate of an installed site has expired, warns" certificate_old
ok "HTTPS: the certificate doesn't fit the new address, stops until one changes" certificate_other_address

done_testing
