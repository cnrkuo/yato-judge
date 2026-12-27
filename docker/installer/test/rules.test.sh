#!/bin/sh
# The rules for answers: what is taken, what is cleaned, and why the rest is refused.
set -eu
. "$(dirname "$0")/harness.sh"

# ------------------------------------------------------------------------------ rules
new_case rules
rules=$c
part rule <<'PART'
start_up
if "$@"; then printf 'takes %s\n' "$value"; else printf 'refuses: %s\n' "$why"; fi
PART
rule() { run_with "$rules" /nonexistent sh "$rules/rule.sh" "$@" 2>&1; }
takes() { # takes <rule> <typed> <what it becomes>
  answer=$(rule "$1" "$2")
  [ "$answer" = "takes $3" ] || { echo "$1 '$2': $answer"; return 1; }
}
refuses() { # refuses <rule> <typed> <reason>
  answer=$(rule "$1" "$2")
  case $answer in "refuses: "*"$3"*) ;; *) echo "$1 '$2': $answer"; return 1 ;; esac
}

names() {
  takes check_name judge.school.edu judge.school.edu &&
    takes check_name 'https://Judge.School.edu./login ' judge.school.edu &&
    takes check_name 'http://judge.school.edu:443/?a=b' judge.school.edu &&
    takes check_name 'ｊｕｄｇｅ．school。edu　' judge.school.edu &&
    takes check_name xn--fiq228c.tw xn--fiq228c.tw
}
no_names() {
  refuses check_name 203.0.113.7 '203.0.113.7 is an address. The site needs a name, such as judge.school.edu.' &&
    refuses check_name 'https://203.0.113.7/' '203.0.113.7 is an address.' &&
    refuses check_name 2001:db8::5 '2001:db8::5 is an address.' &&
    refuses check_name judge.school.edu:8443 'Leave out :8443, YATO uses 443.' &&
    refuses check_name judge 'judge is only part of a name.' &&
    refuses check_name 'judge school.edu' 'A domain name has no spaces in it.' &&
    refuses check_name '裁判.school.edu' 'Type the name in its xn-- form.' &&
    refuses check_name judge_1.school.edu "judge_1.school.edu isn't a domain name." &&
    refuses check_name judge..edu "isn't a domain name." &&
    refuses check_name -judge.school.edu "isn't a domain name." &&
    refuses check_name "$(printf '%064d' 0).school.edu" "isn't a domain name." &&
    refuses check_name '' 'Type a name, such as judge.school.edu.'
}
school_addresses() {
  takes check_school_address 192.168.10.5 192.168.10.5 &&
    takes check_school_address ' http://192.168.10.5/ ' 192.168.10.5 &&
    takes check_school_address '１９２.168.10.5' 192.168.10.5 &&
    takes check_school_address Judge.School.local judge.school.local &&
    refuses check_school_address 192.168.10.9 "This server doesn't have the address 192.168.10.9. It has 192.168.10.5." &&
    refuses check_school_address 192.168.10.300 "This server doesn't have the address 192.168.10.300." &&
    refuses check_school_address 127.0.0.1 "This server doesn't have the address 127.0.0.1." &&
    refuses check_school_address judge 'judge is only part of a name.'
}
plain_addresses() { # from a flag, or the public one: this server may not know it
  takes check_address 203.0.113.7 203.0.113.7 &&
    refuses check_address 203.0.113.300 "203.0.113.300 isn't an address. One looks like 203.0.113.7." &&
    refuses check_address 203.0.113 "isn't an address." &&
    refuses check_address 203.0.113.007 "isn't an address." &&
    refuses check_address judge.school.edu "isn't an address." &&
    refuses check_address fd00::5 'YATO needs an IPv4 address here' &&
    refuses check_address 0.0.0.0 '0.0.0.0 means every address of this server. Type the one that people use.'
}
kinds() { # one of the words, and nothing around it
  takes check_access both both &&
    refuses check_access 'lan both' 'Choose internet, lan or both.' &&
    takes check_tls files files &&
    takes check_tls proxy proxy &&
    refuses check_tls 'my files' 'Choose auto, files or proxy.' &&
    refuses check_tls 'no proxy' 'Choose auto, files or proxy.'
}
# One on this server is 127.0.0.1, whatever people call it: then YATO's port stays
# closed to everyone else, and the site believes that web server.
proxies_here() {
  for here in 127.0.0.1 '127.0.0.1,' 127.0.0.0/8 Localhost ::1 '::1 ,' ::1/128 0:0:0:0:0:0:0:1 0::0:0001/128 \
    '127.0.0.1, ::1' 192.168.10.5; do
    takes check_proxy "$here" 127.0.0.1 || return 1
  done
}
proxies_in_docker() { # containers know this server by such an address, and 127.0.0.1 is their own
  printf '%s\n' '2: eth0    inet 192.168.10.5/24 brd 192.168.10.255 scope global eth0' \
    '4: docker0    inet 172.17.0.1/16 brd 172.17.255.255 scope global docker0' > "$rules/ipaddr"
  takes check_proxy 172.17.0.1 gateway && takes check_proxy 192.168.10.5 127.0.0.1 &&
    takes check_proxy 172.17.0.9 172.17.0.9 && _told=0 || _told=1
  rm "${rules:?}/ipaddr"
  return "$_told"
}
# For another one, what the site can read in TRUSTED_PROXIES and will meet. It skips the
# rest without a word, and then nobody can sign in through that web server.
proxies() {
  takes check_proxy ' 10.0.0.2 ' 10.0.0.2 &&
    takes check_proxy 10.0.0.0/8 10.0.0.0/8 &&
    takes check_proxy 0.0.0.0/0 0.0.0.0/0 &&
    takes check_proxy 255.255.255.255/32 255.255.255.255/32 &&
    takes check_proxy '10.0.0.2, 10.0.0.3 gateway' '10.0.0.2 10.0.0.3 gateway'
}
no_proxies() {
  for wrong in 999.999.999.999 10.0.0.256 010.0.0.2 10.0.0 10.0.0.2.4 10.0.0.2/33 10.0.0.2/99 10.0.0.2/ 10.0.0.2/8/8 \
    10.0.0.2:3000 : proxy.school.edu http://10.0.0.2 '*' 127.school.edu \
    fd00::a1 fd00::/64 2001:db8:0:0:0:0:0:5 ::ffff:10.0.0.2 ::ffff:127.0.0.1 :: ::/0 ::1:1; do # IPv6 never arrives
    refuses check_proxy "$wrong" "$wrong isn't an IPv4 address. One looks like 10.0.0.2." || return 1
  done
  [ "$(rule check_proxy '10.0.0.2, 10.0.0.300')" = "refuses: 10.0.0.300 isn't an IPv4 address. One looks like 10.0.0.2." ] &&
    refuses check_proxy '127.0.0.1, 10.0.0.2' 'For the web server here, write gateway instead of 127.0.0.1.' &&
    refuses check_proxy '10.0.0.2 localhost' 'For the web server here, write gateway instead of localhost.' &&
    refuses check_proxy '::1/128,10.0.0.2' 'For the web server here, write gateway instead of ::1/128.' &&
    refuses check_proxy 0.0.0.0 'Type its address, such as 10.0.0.2.' &&
    refuses check_proxy ' , ' 'Type its address, such as 10.0.0.2.' &&
    refuses check_proxy '' 'Type its address, such as 10.0.0.2.'
}
usernames() {
  takes check_username ' MrChen ' mrchen &&
    takes check_username 'ｍｒｃｈｅｎ' mrchen &&
    takes check_username a.b_1 a.b_1 &&
    refuses check_username a 'A username has 2 to 30 characters' &&
    refuses check_username "$(printf 'a%030d' 0)" 'A username has 2 to 30 characters' &&
    refuses check_username 'mr chen' 'a to z, digits, dots and underscores' &&
    refuses check_username 陳老師 'a to z, digits, dots and underscores' &&
    refuses check_username 12345 "can't be only digits" &&
    refuses check_username .. "can't be only dots" &&
    refuses check_username a...b "can't have three dots in a row"
}
emails() {
  takes check_email ' mrchen@school.edu ' mrchen@school.edu &&
    takes check_email 'mrchen＠school．edu' mrchen@school.edu &&
    takes check_email Mr.Chen+judge@cs.school.edu.tw Mr.Chen+judge@cs.school.edu.tw &&
    refuses check_email mrchen 'One looks like name@school.edu.' &&
    refuses check_email mrchen@school 'One looks like name@school.edu.' &&
    refuses check_email 'mr chen@school.edu' 'One looks like name@school.edu.' &&
    refuses check_email "$(printf '%060d' 0)@school.edu" 'up to 64 characters'
}
passwords() {
  takes check_password ' a "\$x" ' ' a "\$x" ' &&
    takes check_password 密碼一二三四 密碼一二三四 &&
    refuses check_password 12345 'needs at least 6 characters' &&
    refuses check_password 密碼一二三 'needs at least 6 characters' &&
    refuses check_password "$(printf '%0129d' 0)" 'up to 128 characters' &&
    refuses check_password "secret$(printf '\033')[D" "a key in it that isn't a character"
}
# Caddy refuses all of its settings for a space there, and the authority asks for
# something else when there is an arrow key in it.
odd_copy='There is a space or another odd character in it. Copy it once more.'
authorities() {
  takes check_authority ' https://acme.example.org/directory ' https://acme.example.org/directory &&
    takes check_authority 'https://[fd00::5]:14000/v2/DV90?a=b' 'https://[fd00::5]:14000/v2/DV90?a=b' &&
    refuses check_authority acme.example.org 'That address starts with https://. The authority calls it its ACME directory.' &&
    refuses check_authority 'https://acme.example.org/direct ory' "$odd_copy" &&
    refuses check_authority "https://acme.example.org/dir$(printf '\033')[D" "$odd_copy" &&
    refuses check_authority "https://acme.example.org/$(printf 'a\nb')" "$odd_copy" &&
    refuses check_authority 'https://acme.example.org/{path}' "$odd_copy"
}
copied_keys() { # the key ID and its key
  takes check_copied ' AbC_-9.= ' AbC_-9.= &&
    takes check_copied '' '' &&
    refuses check_copied 'kid 1' "$odd_copy" &&
    refuses check_copied 'kid"1' "$odd_copy" &&
    refuses check_copied 'kid１裁' "$odd_copy" &&
    refuses check_copied "kid$(printf '\033')[D" "$odd_copy"
}
time_zones() {
  takes check_time_zone Asia/Taipei Asia/Taipei &&
    takes check_time_zone UTC UTC &&
    refuses check_time_zone Taipei "This server doesn't know the time zone Taipei. Use a name such as Asia/Taipei." &&
    refuses check_time_zone asia/tokyo 'Use a name such as Asia/Tokyo.' &&
    refuses check_time_zone posix/Asia/Taipei 'Use a name such as Asia/Taipei.' &&
    refuses check_time_zone ../zoneinfo/Asia/Taipei 'Use a name such as Asia/Taipei.' &&
    refuses check_time_zone Asia//Taipei 'Use a name such as Asia/Taipei.' && # the same file, but no name
    refuses check_time_zone Asia/./Taipei 'Use a name such as Asia/Taipei.' &&
    refuses check_time_zone Asia 'Use a name such as Asia/Taipei.' &&
    refuses check_time_zone tzdata.zi 'Use a name such as Asia/Taipei.'
}
no_zone_files() { # a system without them can't tell, and the site knows them all
  mv "$rules/zoneinfo" "$rules/zoneinfo.away"
  if takes check_time_zone Asia/Taipei Asia/Taipei &&
    refuses check_time_zone 'Taipei time' 'Use a name such as Asia/Taipei.' &&
    refuses check_time_zone tokyo 'Use a name such as Asia/Taipei.' &&
    refuses check_time_zone "$(printf 'Asia/Taipei\nAsia/Tokyo')" 'Use a name such as Asia/Taipei.'; then st=0; else st=1; fi
  mv "$rules/zoneinfo.away" "$rules/zoneinfo"
  return "$st"
}
# A flag can hold a line break, which nobody can type. The rules look at the whole
# answer, or its second line would reach the settings and the Caddyfile.
broken_lines() {
  lines() { printf '%s\n%s' "$1" "$2"; }
  refuses check_name "$(lines judge.school.edu bad)" 'A domain name has no spaces in it.' &&
    refuses check_school_address "$(lines 192.168.10.5 bad)" 'A domain name has no spaces in it.' &&
    refuses check_address "$(lines 10.0.0.5 10.0.0.6)" "10.0.0.5 10.0.0.6 isn't an address." &&
    refuses check_username "$(lines mrchen wang)" 'a to z, digits, dots and underscores' &&
    refuses check_email "$(lines a@school.edu b@school.edu)" 'One looks like name@school.edu.' &&
    refuses check_time_zone "$(lines Asia/Taipei Asia/Tokyo)" "This server doesn't know the time zone Asia/Taipei Asia/Tokyo." &&
    refuses check_site_name "$(lines Lab SESSION_SECRET=x)" 'There is a line break in it.' &&
    refuses check_password "$(lines mrchen secret)" 'There is a line break in it.' &&
    takes check_proxy "$(lines 10.0.0.2 10.0.0.3)" '10.0.0.2 10.0.0.3' &&
    takes check_name "$(printf 'judge.school.edu\r')" judge.school.edu &&
    takes check_name 'judge.school.edu
' judge.school.edu
}
site_names() {
  takes check_site_name '  北一女 "Judge" $1 ' '北一女 "Judge" $1' &&
    takes check_site_name 'Ａ Judge　' 'Ａ Judge' &&
    refuses check_site_name "Lab$(printf '\033')[D" "a key in it that isn't a character" &&
    refuses check_site_name '' 'Type a name for the site.'
}

ok "names: copied from a browser, are cleaned" names
ok "names: that can't work, say what is wrong with them" no_names
ok "school addresses: this server's own or a name, nothing else" school_addresses
ok "addresses: any that is one, nothing else" plain_addresses
ok "who uses the site, and its certificate: one of the choices, nothing else" kinds
ok "proxies: one on this server, is 127.0.0.1 in any spelling" proxies_here
ok "proxies: this server's address on a Docker network, is gateway" proxies_in_docker
ok "proxies: every address and network the site can read, is taken" proxies
ok "proxies: anything else, is named" no_proxies
ok "usernames: the site's own rules" usernames
ok "e-mail addresses: the site's own rules" emails
ok "passwords: any characters, and enough of them" passwords
ok "authorities: a web address without odd characters" authorities
ok "keys from an authority: one word without odd characters" copied_keys
ok "time zones: the ones this server knows" time_zones
ok "time zones: a server without the list, takes what looks like one" no_zone_files
ok "site names: any text on one line" site_names
ok "every rule: an answer with a line break in it, is refused as a whole" broken_lines

# ------------------------------------------------------------------ certificate files
certificates_in "$rules"
part rule-files <<'PART'
start_up
domain=$SITE lan_addr=192.168.10.5 as_root='sudo '
if [ "$1" = check_key ]; then cert=$CASE/$3; fi
if "$1" "$2"; then printf 'takes %s\n' "$value"; else printf 'refuses: %s\n' "$why"; fi
PART
site_is=judge.school.edu
rule_files() {
  (cd "$rules" && run_with "$rules" /nonexistent env SITE="$site_is" sh "$rules/rule-files.sh" "$@") 2>&1
}
file() { # file takes|refuses <rule> <typed> <what it becomes, or the reason> [<certificate>]
  answer=$(rule_files "$2" "$3" "${5:-}")
  case $1/$answer in
    takes/"takes $4") ;;
    refuses/"refuses: "*"$4"*) ;;
    *) echo "$2 '$3': $answer"; return 1 ;;
  esac
}
certificates() {
  file takes check_certificate "$rules/judge.crt" "$rules/judge.crt" &&
    file takes check_certificate ./judge.crt "$rules/judge.crt" &&
    file takes check_certificate wild.crt "$rules/wild.crt" || return 1
  # systemd refuses .. in a path. A link is kept, because a renewal may lead it elsewhere.
  mkdir -p "$rules/live" "$rules/deep/down"
  ln -sf ../judge.crt "$rules/live/judge.crt"
  ln -sfn deep/down "$rules/below"
  file takes check_certificate "../${rules##*/}/live/judge.crt" "$rules/live/judge.crt" &&
    file takes check_certificate gone/../live/judge.crt "$rules/live/judge.crt" &&
    file takes check_certificate below/../../judge.crt "$rules/judge.crt" || return 1
  site_is=
  file takes check_certificate address.crt "$rules/address.crt"; st=$?
  site_is=judge.school.edu
  return "$st"
}
no_certificates() {
  file refuses check_certificate /srv/none.crt 'There is no file /srv/none.crt on this server.' &&
    file refuses check_certificate judge.key "judge.key isn't a certificate. Such a file starts with -----BEGIN CERTIFICATE-----." &&
    file refuses check_certificate other.crt "This certificate isn't for judge.school.edu. It is for mail.school.edu and school.edu." &&
    file refuses check_certificate address.crt "This certificate isn't for judge.school.edu. It is for 192.168.10.5." &&
    file refuses check_certificate '' "Type the file's path"
}
odd_file_names() { # the settings hold the path on one line
  for odd in "$(printf 'judge\ncopy.crt')" "$(printf 'judge\033[D.crt')"; do cp "$rules/judge.crt" "$rules/$odd"; done
  file refuses check_certificate "$(printf 'judge\ncopy.crt')" 'There is a line break in it.' &&
    file refuses check_certificate "$(printf 'judge\033[D.crt')" "There is a key in it that isn't a character"
}
expired_certificate() {
  file refuses check_certificate old.crt 'This certificate expired on '
}
keys() {
  file takes check_key judge.key "$rules/judge.key" judge.crt &&
    file refuses check_key other.key "This key doesn't belong to that certificate." judge.crt &&
    file refuses check_key judge.crt "judge.crt isn't a private key." judge.crt || return 1
  openssl pkey -in "$rules/judge.key" -aes256 -passout pass:x -out "$rules/locked.key" 2> /dev/null
  file refuses check_key locked.key "This key is locked with a password, and YATO can't type it. Make a copy without one: \`sudo openssl pkey -in $rules/locked.key -out unlocked.key\`" judge.crt
}

ok "certificate: readable, for this site and still valid, is taken" certificates
ok "certificate: missing, not one, or for another site, says which" no_certificates
ok "certificate: a path with a line break or an arrow key in it, is refused" odd_file_names
ok "certificate: expired, says since when" expired_certificate
ok "key: only the one that belongs to the certificate" keys

exit "$failed"
