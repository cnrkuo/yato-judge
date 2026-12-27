#!/bin/sh
# The questions, on a real terminal.
set -eu
. "$(dirname "$0")/harness.sh"

# ---------------------------------------------------------------------- conversations
# talk "<flags>" [<question> <typed>]…: checks and questions alone, on a terminal.
# The answers are in $c/answers afterwards.
talk() {
  part talk <<'PART'
start_up
parse_flags "$@"
become_admin
open_terminal
look_for_site
check_server > /dev/null
collect_answers
for name in site_name access domain lan_addr public_addr tls_mode acme_ca eab_kid eab_hmac cert key \
  proxy_address time_zone owner_username owner_email owner_password; do
  eval "printf '%s=%s\n' $name \"\$$name\""
done > "$CASE/answers"
PART
  flags=$1; shift
  dialog "${started_by:-sh $c/talk.sh} --dir $c/opt $flags" "$@"
}
# For conversations about something else.
owner='--owner-username mrchen --owner-email mrchen@school.edu'
export YATO_OWNER_PASSWORD=s3cret-1
no_owner() ( unset YATO_OWNER_PASSWORD; "$@" )

enter_enter_enter() {
  new_case enter
  no_owner talk '' 'Site name [YATO Judge]:' '\n' 'Choose [1]:' '\n' 'Username:' 'mrchen\n' \
    'E-mail:' 'mrchen@school.edu\n' 'Password (hidden, at least 6 characters):' 's3cret-1\n' \
    'The same password again:' 's3cret-1\n' &&
    answered 'site_name=YATO Judge' access=lan domain= lan_addr=192.168.10.5 tls_mode=internal \
      time_zone=Asia/Taipei owner_username=mrchen owner_email=mrchen@school.edu owner_password=s3cret-1
}
on_the_screen() { # the words and their order, as approved
  new_case on-the-screen
  no_owner talk '' 'Site name' 'Lab Judge\n' 'Choose' '1\n' 'Username' 'mrchen\n' 'E-mail' 'mrchen@school.edu\n' \
    'Password' 's3cret-1\n' 'again' 's3cret-1\n' || return 1
  cat > "$c/want" <<'WANT'

Press Enter to accept the answer in [brackets]. You can still change
everything before the install starts.

Site name [YATO Judge]: Lab Judge

Who will use the site?
  1) People on the school network
  2) People on the internet
  3) Both, with lab computers connecting directly
Choose [1]: 1

The owner account manages the whole site. Make yours now.
Username: mrchen
E-mail: mrchen@school.edu
Password (hidden, at least 6 characters):
The same password again:
WANT
  final_screen | sed 's/ $//' | diff "$c/want" -
}
password_hidden() { # also the second one, when it is typed before its question shows
  new_case password-hidden
  no_owner talk "$owner" 'Site name' '\n' 'Choose' '\n' 'Password' 's3cret-1\ns3cret-1\n' &&
    answered owner_password=s3cret-1 && ! grep -q 's3cret' "$c/screen" "$c/calls" &&
    # afterwards the terminal shows typing again
    [ "$(grep '^stty -\?echo' "$c/calls")" = "$(printf 'stty -echo\nstty echo')" ]
}
passwords_differ() {
  new_case passwords-differ
  no_owner talk "$owner" 'Site name' '\n' 'Choose' '\n' 'Password' 's3cret-1\n' 'again' 's3cret-2\n' \
    'The two passwords differ.' '' 'Password' '12345\n' 'at least 6 characters.' '' 'Password' 's3cret-3\n' \
    'again' 's3cret-3\n' && answered owner_password=s3cret-3
}
stopped_at_password() {
  new_case stopped-at-password
  part stopped <<'PART'
trap : INT
sh "$CASE/talk.sh" "$@" || true
stty -a < /dev/tty > "$CASE/terminal"
PART
  # The same terminal goes on after the installer stopped.
  no_owner talk "$owner" 'Site name' '\n' 'Choose' '\n' 'Password' '\003' || true
  no_owner dialog "sh $c/stopped.sh --dir $c/opt $owner" 'Site name' '\n' 'Choose' '\n' 'Password' 's3\003' || true
  showed 'Stopped. Nothing has changed on this server.' && grep -q '[ ;]echo ' "$c/terminal"
}
wrong_then_right() {
  new_case wrong-then-right
  no_owner talk '' 'Site name' '\n' 'Choose' '4\n' 'Type a number from 1 to 3.' '' 'Choose' '1)\n' \
    'Username:' 'mr chen\n' 'a to z, digits' '' 'Username:' 'MrChen\n' 'E-mail:' 'mrchen\n' \
    'One looks like name@school.edu.' '' 'E-mail:' 'mrchen@school.edu\n' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' &&
    answered access=lan owner_username=mrchen
}
chinese_keyboard() {
  new_case chinese-keyboard
  no_owner talk '' 'Site name' 'Ａ１\n' 'Choose' '２\n' 'Domain name' 'judge．school．edu\n' 'Username:' 'ｍｒｃｈｅｎ\n' \
    'E-mail:' 'mrchen＠school．edu\n' 'Password' 'ｓｅｃｒｅｔ１\n' 'again' 'ｓｅｃｒｅｔ１\n' &&
    answered 'site_name=Ａ１' access=internet domain=judge.school.edu owner_username=mrchen \
      owner_email=mrchen@school.edu owner_password=ｓｅｃｒｅｔ１
}
internet_site() {
  new_case internet-site
  talk "$owner" 'Site name' '\n' 'Choose' '2\n' 'Domain name, such as judge.school.edu:' 'https://judge.school.edu/\n' &&
    answered access=internet domain=judge.school.edu public_addr=203.0.113.7 lan_addr=192.168.10.5 tls_mode=auto
}
no_domain_way_on() {
  new_case no-domain
  talk "$owner" 'Site name' '\n' 'Choose [1]:' '3\n' 'Domain name' '\n' \
    'Ask your school for one' '' 'Choose [1]:' '\n' &&
    showed 'A site on the internet needs a name of its own. Ask your school for one, or choose the school network for now.' &&
    answered access=lan domain= lan_addr=192.168.10.5 tls_mode=internal
}
two_addresses() {
  cat > "$c/ipaddr" <<'IP'
1: lo    inet 127.0.0.1/8 scope host lo\       valid_lft forever preferred_lft forever
2: eth0    inet 192.168.10.5/24 brd 192.168.10.255 scope global eth0\       valid_lft forever preferred_lft forever
3: eth1    inet 10.0.0.5/24 brd 10.0.0.255 scope global eth1\       valid_lft forever preferred_lft forever
4: docker0    inet 172.17.0.1/16 brd 172.17.255.255 scope global docker0\       valid_lft forever preferred_lft forever
5: br-0123456789ab    inet 172.18.0.1/16 brd 172.18.255.255 scope global br-0123456789ab\       valid_lft forever preferred_lft forever
IP
}
several_addresses() {
  new_case several-addresses
  two_addresses
  talk "$owner" 'Site name' '\n' 'Choose' '1\n' 'Which address will people type?' '' \
    "3) A name in the school's DNS" '' 'Choose [1]:' '2\n' &&
    showed '1) 192.168.10.5 2) 10.0.0.5 3) A name' && answered domain= lan_addr=10.0.0.5
}
ten_choices() {
  new_case ten-choices
  for i in 1 2 3 4 5 6 7 8 9; do
    echo "$i: eth$i    inet 10.0.$i.5/24 brd 10.0.$i.255 scope global eth$i"
  done > "$c/ipaddr"
  talk "$owner" 'Site name' '\n' 'Choose' '1\n' "10) A name in the school's DNS" '' 'Choose [1]:' '11\n' \
    'Type a number from 1 to 10.' '' 'Choose [1]:' '10\n' 'Name, such as' 'judge.school.edu\n' \
    'do lab computers use?' '' 'Choose [1]:' '9\n' && answered domain=judge.school.edu lan_addr=10.0.9.5
}
no_address() { # its cable is out, and what it downloads is here already
  new_case no-address
  echo '1: lo    inet 127.0.0.1/8 scope host lo' > "$c/ipaddr"
  if talk "$owner"; then return 1; fi
  showed '✗ This server has no IPv4 address of its own, such as 192.168.10.5. Check its network connection, or name the address that people use with --lan-address.' \
    'Nothing has changed on this server.' && hid 'Site name' || return 1
  look "$owner --site-name Lab --access lan --lan-address 10.0.0.5" "$install_key" '\n' &&
    showed "This server doesn't have the address 10.0.0.5. It has none." && answered lan_addr=10.0.0.5
}
school_name() {
  new_case school-name
  two_addresses
  talk "$owner" 'Site name' '\n' 'Choose' '1\n' 'Choose [1]:' '3\n' 'Name, such as judge.school.edu' '\n' \
    'Which address will people type?' '' 'Choose' '3\n' 'Name, such as' '192.168.10.9\n' \
    "doesn't have the address 192.168.10.9." '' 'Name, such as' 'Judge.school.edu\n' \
    'Which address of this server do lab computers use?' '' 'Choose [1]:' '2\n' &&
    showed 'It has 192.168.10.5 and 10.0.0.5.' &&
    answered access=lan domain=judge.school.edu lan_addr=10.0.0.5 tls_mode=internal
}
both_ways() {
  new_case both-ways
  two_addresses
  talk "$owner" 'Site name' '\n' 'Choose' '3\n' 'Domain name' 'judge.school.edu\n' \
    'Which address of this server do lab computers use?' '' 'Choose [1]:' '2\n' &&
    answered access=both domain=judge.school.edu public_addr=203.0.113.7 lan_addr=10.0.0.5 tls_mode=auto
}
lost_lab_address() { # the review screen said to type 3, because the network gave the server another one
  new_case lost-lab-address
  installed_site 1.2.3 YATO_DOMAIN=judge.school.edu YATO_LAN_ADDRESS=192.168.10.9
  : > "$c/containers"
  look '' "$start_key" '3\n' 'Choose [2]:' '\n' 'Name, such as judge.school.edu [judge.school.edu]:' '\n' \
    'Which address of this server do lab computers use?' '' 'Choose [1]:' '\n' "$start_key" '\n' &&
    showed "1) 192.168.10.5 2) 192.168.10.9, which this server doesn't have" \
      "It needs this record in the school's own DNS: judge.school.edu A 192.168.10.5" &&
    answered access=lan domain=judge.school.edu lan_addr=192.168.10.5
}
passed_on_lab_address() { # something passes visitors on to it: only the name changes
  new_case passed-on-lab-address
  installed_site 1.2.3 YATO_ACCESS=both YATO_DOMAIN=judge.school.edu YATO_LAN_ADDRESS=192.168.10.9 YATO_TLS=auto
  : > "$c/containers"
  look '' "$start_key" '3\n' 'Domain name' 'exam.school.edu\n' 'Choose [1]:' '2\n' "$start_key" '\n' &&
    answered access=both domain=exam.school.edu lan_addr=192.168.10.9
}
public_lookup_down() {
  new_case lookup-down
  echo ip.test > "$c/silent"
  talk "$owner" 'Site name' '\n' 'Choose' '2\n' 'Domain name' 'judge.school.edu\n' \
    "This server's public address can't be looked up." '' 'Public address, such as 203.0.113.7:' '198.51.100\n' \
    "198.51.100 isn't an address." '' 'Public address' '198.51.100.9\n' &&
    answered public_addr=198.51.100.9
}
utc_asks_zone() {
  new_case utc
  clock_on Etc/UTC
  talk "$owner" 'Site name' '\n' 'Choose' '\n' 'Time zone for contest times [Asia/Taipei]:' 'Tokyo\n' \
    'Use a name such as Asia/Tokyo.' '' 'Time zone' 'Asia/Tokyo\n' && answered time_zone=Asia/Tokyo
}
own_clock() {
  new_case own-clock
  clock_on Asia/Tokyo
  talk "$owner" 'Site name' '\n' 'Choose' '\n' && answered time_zone=Asia/Tokyo
}
flags_answer() { # what a flag says isn't asked
  new_case flags-answer
  talk "$owner --site-name Lab --access internet --domain judge.school.edu --timezone Asia/Tokyo" &&
    answered site_name=Lab access=internet domain=judge.school.edu time_zone=Asia/Tokyo &&
    ! grep -q 'Press Enter' "$c/screen"
}
some_flags() {
  new_case some-flags
  talk "$owner --site-name Lab --access internet" 'Domain name' 'judge.school.edu\n' &&
    answered access=internet domain=judge.school.edu
}
behind_sudo() ( # as in `curl … | sudo sh`, here with the question first that hides its answer
  new_case behind-sudo
  : > "$c/root"
  started_by="cat $c/talk.sh | sudo-rs sh -s --"
  no_owner talk "$owner --site-name Lab --access lan" 'Password' 'horse-1\n' 'again' 'horse-1\n' &&
    answered site_name=Lab owner_password=horse-1 && hid horse-1
)
nobody_gets_the_keyboard() {
  new_case keyboard
  look "$owner" 'Site name' '\n' 'Choose' '\n' "$install_key" '\n' && grep -q '^sudo docker' "$c/calls" || return 1
  [ ! -e "$c/keyboard" ] || { cat "$c/keyboard"; return 1; }
}
first_question_soon() {
  new_case first-question
  dialog "sh $installer --dir $c/opt --bundle $bundle" 'Site name' '\003' || true
  final_screen | sed '/^Site name/,$d' | grep -c . > "$c/lines"
  [ "$(cat "$c/lines")" -le 10 ]
}

ok "questions: Enter at every default, is a school-network site" enter_enter_enter
ok "questions: the screen, has the approved words" on_the_screen
ok "questions: the password, is never shown" password_hidden
ok "questions: another password the second time, asks both again" passwords_differ
ok "questions: Ctrl-C at the password, turns visible typing back on" stopped_at_password
ok "questions: a wrong answer, says why and asks again" wrong_then_right
ok "questions: a Chinese keyboard left on, counts like plain letters" chinese_keyboard
ok "questions: people on the internet, asks for the domain name" internet_site
ok "questions: no domain yet, offers the school network" no_domain_way_on
ok "questions: several addresses, offers each and a name" several_addresses
ok "questions: nine addresses, the tenth choice can be typed too" ten_choices
ok "questions: no address at all, says so before asking anything" no_address
ok "questions: a name in the school's DNS, asks which address it leads to" school_name
ok "questions: both, asks which address lab computers use" both_ways
ok "questions: the lab computers' address is gone, offers the one there is" lost_lab_address
ok "questions: the lab computers' address is another machine's, can be kept" passed_on_lab_address
ok "questions: the public address can't be looked up, asks for it" public_lookup_down
ok "questions: a clock on UTC, asks for the time zone" utc_asks_zone
ok "questions: a clock on local time, uses its zone" own_clock
ok "questions: every answer from a flag, asks nothing" flags_answer
ok "questions: some answers from flags, asks for the rest" some_flags
ok "questions: the first one, comes after at most 10 lines" first_question_soon
ok "terminal: behind a pipe and Ubuntu 26.04's sudo, asks and goes on" behind_sudo
ok "terminal: the programs it starts, get no input" nobody_gets_the_keyboard

# ------------------------------------------------------------------ what is there already
owner_asked() {
  new_case no-account
  installed_site 1.2.0
  rm -f "${c:?}/accounts"
  no_owner talk '' 'Username:' 'mrchen\n' 'E-mail:' 'mrchen@school.edu\n' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' &&
    ! grep -q 'Site name' "$c/screen" && answered owner_username=mrchen
}
owner_there() {
  new_case has-account
  installed_site 1.2.0
  no_owner talk '' && answered site_name=Test access=lan lan_addr=192.168.10.5 tls_mode=internal owner_username=
}
by_hand() { # with docker/prod.sh: secrets and a name, but none of the installer's answers
  new_case by-hand
  installed_site 1.2.0
  sed -i '/^YATO_\|^COMPOSE_PROFILES/d' "$c/opt/yato/.env.production"
  no_owner talk '' 'Who will use the site?' '' 'Choose [1]:' '\n' && ! grep -q 'Site name' "$c/screen" &&
    answered site_name=Test access=lan lan_addr=192.168.10.5 tls_mode=internal
}
never_answered() { # version 0.4 wrote the file before its first question
  new_case never-answered
  installed_site 1.2.3 'SITE_NAME=YATO Judge'
  rm "${c:?}/volumes"
  sed -i '/^YATO_\|^COMPOSE_PROFILES/d' "$c/opt/yato/.env.production"
  talk "$owner" 'Site name [YATO Judge]:' 'Lab\n' 'Choose [1]:' '\n' && answered site_name=Lab access=lan
}
stopped_halfway() {
  new_case stopped-halfway
  installed_site 1.2.3 'YATO_OWNER_USERNAME="mrchen"' 'YATO_OWNER_EMAIL="mrchen@school.edu"'
  rm "${c:?}/volumes"
  no_owner talk '' "The owner's password isn't saved, so type it once more." '' \
    'Password' 's3cret-1\n' 'again' 's3cret-1\n' &&
    ! grep -q 'Site name\|Username:' "$c/screen" &&
    answered site_name=Test owner_username=mrchen owner_email=mrchen@school.edu owner_password=s3cret-1
}

ok "installed: a site without any account, asks for the owner" owner_asked
ok "installed: a site with accounts, asks nothing" owner_there
ok "installed: set up by hand, asks only what is missing" by_hand
ok "unfinished: stopped before the first answer, asks everything" never_answered
ok "unfinished: stopped after the answers, asks only for the password" stopped_halfway

# ------------------------------------------------------------- another program on port 80
behind_other_server() {
  new_case behind-nginx
  printf '80 nginx\n443 nginx\n' > "$c/ports"
  talk "$owner" 'Only one program can use ports 80 and 443.' '' '2) Keep nginx, and put YATO behind it' '' \
    'Choose [1]:' '2\n' 'Site name' '\n' 'Choose' '\n' &&
    answered tls_mode=proxy proxy_address=127.0.0.1 access=lan
}
free_the_port() {
  new_case free-the-port
  echo '80 nginx' > "$c/ports"
  if talk "$owner" 'Only one program can use port 80.' '' 'Choose [1]:' '\n'; then return 1; fi
  showed 'If nothing here needs nginx, turn it off with `sudo systemctl disable --now nginx`. Then run the same command again.' \
    'Nothing has changed on this server.' && ! grep -q '^systemctl' "$c/calls"
}
behind_container() {
  new_case behind-container
  printf '80 docker-proxy\n' > "$c/ports"
  echo '80 npm' > "$c/others"
  talk "$owner" '1) Stop here' '' '2) Keep "npm"' '' 'Choose [1]:' '2\n' 'Site name' '\n' 'Choose' '\n' &&
    answered tls_mode=proxy proxy_address=gateway || return 1
  if talk "$owner" 'Choose [1]:' '1\n'; then return 1; fi
  showed 'stop it with `sudo docker stop npm`'
}

between_two_servers() { # YATO goes behind the one that HTTPS visitors reach
  new_case between-two
  printf '80 nginx\n443 docker-proxy\n' > "$c/ports"
  echo '443 npm' > "$c/others"
  talk "$owner" 'Only one program can use each port.' '' '1) Stop here, to turn nginx and "npm" off first' '' \
    '2) Keep both, and put YATO behind "npm"' '' 'Choose [1]:' '2\n' 'Site name' '\n' 'Choose' '\n' &&
    answered tls_mode=proxy proxy_address=gateway || return 1
  if talk "$owner" 'Choose [1]:' '1\n'; then return 1; fi
  showed 'If nothing here needs nginx, turn it off with `sudo systemctl disable --now nginx`.' \
    'If nothing here needs "npm", stop it with `sudo docker stop npm`. Then run the same command again.' \
    'Nothing has changed on this server.' || return 1
  printf '80 docker-proxy\n443 apache2\n' > "$c/ports"
  echo '80 npm' > "$c/others"
  talk "$owner" '2) Keep both, and put YATO behind apache2' '' 'Choose [1]:' '2\n' 'Site name' '\n' 'Choose' '\n' &&
    answered tls_mode=proxy proxy_address=127.0.0.1
}
other_programs() { # what the installer can't turn off with a command it knows
  new_case other-programs
  printf '80\n443 openvpn\n' > "$c/ports"
  if talk "$owner" 'Choose [1]:' '1\n'; then return 1; fi
  showed 'Turn the program on port 80 off. Turn openvpn off. Then run the same command again.'
}

ok "port 80: nginx has it, offers to go behind it" behind_other_server
ok "port 80: nginx has it, says how to turn it off" free_the_port
ok "port 80: an app in Docker has it, offers the same" behind_container
ok "ports 80 and 443: two programs have them, offers the one on 443" between_two_servers
ok "ports 80 and 443: programs it doesn't know, still says to turn them off" other_programs

# ------------------------------------------------------------------------------- HTTPS
certs=$tmp/certs
mkdir "$certs"
certificates_in "$certs"
# https "<flags>" [<question> <typed>]…: the question behind line 4 of the review screen
https() {
  part https <<'PART'
start_up
parse_flags "$@"
become_admin
open_terminal
look_for_site
check_server > /dev/null
collect_answers
ask_https
for name in tls_mode acme_ca eab_kid eab_hmac cert key proxy_address; do
  eval "printf '%s=%s\n' $name \"\$$name\""
done > "$CASE/answers"
PART
  flags=$1; shift
  dialog "sh $c/https.sh --dir $c/opt $owner --site-name Lab $flags" "$@"
}
school='--access lan'
internet='--access internet --domain judge.school.edu'

https_files() {
  new_case https-files
  https "$school --domain judge.school.edu" '1) Made on this server' '' '2) My own certificate files' '' \
    '3) Another web server in front of YATO' '' 'Choose [1]:' '2\n' \
    'Certificate file' "$certs/other.crt\\n" "isn't for judge.school.edu" '' 'Certificate file' "$certs/judge.crt\\n" \
    'Key file' "$certs/other.key\\n" "doesn't belong to that certificate" '' 'Key file' "$certs/judge.key\\n" &&
    answered tls_mode=files "cert=$certs/judge.crt" "key=$certs/judge.key"
}
https_back() { # Enter without an answer goes back, first to the certificate, then to the choices
  new_case https-back
  https "$school --domain judge.school.edu" 'Choose [1]:' '2\n' 'Certificate file' "$certs/judge.crt\\n" 'Key file' '\n' \
    'Certificate file' '\n' '1) Made on this server' '' 'Choose [1]:' '\n' && answered tls_mode=internal cert= key=
}
https_authority() {
  new_case https-authority
  https "$internet" "1) Let's Encrypt" '' '3) Another authority (ACME)' '' '4) Another web server in front of YATO' '' \
    'Choose [1]:' '3\n' 'Directory address' 'acme.test\n' 'starts with https://' '' \
    'Directory address' 'https://acme.test/directory\n' 'Key ID' 'kid1\n' 'HMAC key (hidden)' '\n' \
    'The authority gives it together with the key ID.' '' 'HMAC key' 's3cret\n' &&
    answered tls_mode=auto acme_ca=https://acme.test/directory eab_kid=kid1 eab_hmac=s3cret && ! grep -q s3cret "$c/screen"
}
https_odd_copies() { # the key is hidden, so nobody sees what is wrong with it
  new_case https-odd-copies
  https "$internet" 'Choose' '3\n' 'Directory address' 'https://acme.test/direct ory\n' 'a space or another odd character' '' \
    'Directory address' 'https://acme.test/directory\n' 'Key ID' 'kid 1\n' 'a space or another odd character' '' \
    'Key ID' 'kid1\n' 'HMAC key (hidden)' 's3c ret\n' 'a space or another odd character' '' 'HMAC key (hidden):' ' s3cret \n' &&
    answered acme_ca=https://acme.test/directory eab_kid=kid1 eab_hmac=s3cret
}
arrow_key() { # the screen shows the path as if nothing was wrong with it
  new_case arrow-key
  https "$school --domain judge.school.edu" 'Choose [1]:' '\033[A1\n' "There is a key in it that isn't a character" '' \
    'Choose [1]:' '2\n' 'Certificate file' "$certs/jugde\033[D\033[D.crt\n" "There is a key in it that isn't a character" '' \
    'Certificate file' "$certs/judge.crt\n" 'Key file' "$certs/judge.key\n" && hid 'There is no file' &&
    answered "cert=$certs/judge.crt"
}
https_no_key() {
  new_case https-no-key
  https "$internet" 'Choose' '3\n' 'Directory address' 'https://acme.test/directory\n' 'Key ID' '\n' &&
    answered acme_ca=https://acme.test/directory eab_kid= eab_hmac=
}
https_back_to_lets_encrypt() {
  new_case https-lets-encrypt
  https "$internet --acme-ca https://acme.test/directory" 'Choose [3]:' '1\n' && answered tls_mode=auto acme_ca= eab_kid=
}
https_behind() {
  new_case https-behind
  https "$school" 'Choose' '3\n' 'Address of that web server, if it runs elsewhere [127.0.0.1]:' 'proxy.school.edu\n' \
    "proxy.school.edu isn't an IPv4 address. One looks like 10.0.0.2." '' 'Address of that web server' '10.0.0.2\n' &&
    answered tls_mode=proxy proxy_address=10.0.0.2
}

ok "HTTPS: own files, checks both and asks again" https_files
ok "HTTPS: Enter without an answer, goes back" https_back
ok "HTTPS: another authority, asks for its address and key" https_authority
ok "HTTPS: another authority, copied with odd characters, asks again" https_odd_copies
ok "HTTPS: another authority without a key, leaves it out" https_no_key
ok "HTTPS: back to Let's Encrypt, forgets the other authority" https_back_to_lets_encrypt
ok "HTTPS: another web server in front, asks where it is" https_behind
ok "typing: an arrow key in an answer, is named" arrow_key

done_testing
