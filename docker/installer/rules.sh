# The rules for answers. Each check_… leaves the cleaned answer in $value, or
# says in $why what is wrong with it.

refuse() { why=$1; return 1; }

# On one line and without the spaces around it. A Chinese keyboard left on types
# letters, digits and signs that are twice as wide; here they count like plain ones.
plain() {
  printf '%s' "$1" | tr '\n' ' ' | sed \
    -e 'y|０１２３４５６７８９．。｡＠：／－＿　|0123456789...@:/-_ |' \
    -e 'y|ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺ|ABCDEFGHIJKLMNOPQRSTUVWXYZ|' \
    -e 'y|ａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ|abcdefghijklmnopqrstuvwxyz|' \
    -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

no_odd_keys() {
  case $1 in *'
'*) refuse 'There is a line break in it. It must be a single line.'; return ;; esac
  if printf '%s' "$1" | LC_ALL=C grep -q '[[:cntrl:]]'; then
    refuse "There is a key in it that isn't a character, such as an arrow key. Type it again."
  fi
}

check_site_name() {
  value=$(printf '%s' "$1" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
  [ -n "$value" ] || refuse 'Type a name for the site.' || return
  no_odd_keys "$value"
}

check_access() {
  value=$1
  case $1 in internet|lan|both) ;; *) refuse 'Choose internet, lan or both.' ;; esac
}

# ---------------------------------------------------------------------- addresses
# A web address without what a browser puts around the name.
bare_address() {
  plain "$1" | tr 'A-Z' 'a-z' | sed -e 's|^[a-z]*://||' -e 's|[/?#].*||' -e 's|:443$||' -e 's|\.*$||'
}

check_name() { # a domain name
  value=$(bare_address "$1")
  case $value in
    '') refuse 'Type a name, such as judge.school.edu.' ;;
    *' '*) refuse 'A domain name has no spaces in it.' ;;
    *:*:*) refuse "$value is an address. The site needs a name, such as judge.school.edu." ;;
    *:*) refuse "Leave out :${value##*:}, YATO uses 443." ;;
    *[!0-9.]*) ;;
    *.*) refuse "$value is an address. The site needs a name, such as judge.school.edu." ;;
  esac || return
  [ -z "$(printf '%s' "$value" | LC_ALL=C tr -d '\000-\177')" ] ||
    refuse "$value has letters other than a to z. Type the name in its xn-- form." || return
  case $value in
    *.*) ;;
    *) refuse "$value is only part of a name. Type all of it, such as judge.school.edu." ;;
  esac || return
  { [ "${#value}" -le 253 ] && printf '%s\n' "$value" |
    grep -qE '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$'; } ||
    refuse "$value isn't a domain name. One looks like judge.school.edu."
}

check_school_address() { # one of this server's addresses, or a name
  value=$(bare_address "$1")
  case $value in ''|*[!0-9.]*) check_name "$1"; return ;; esac
  own_addresses | grep -qxF -- "$value" ||
    refuse "This server doesn't have the address $value. It has $(what_it_has)."
}

check_address() { # any address: behind a router, this server doesn't know its own
  value=$(bare_address "$1")
  case $value in
    '') refuse 'Type an address, such as 203.0.113.7.' ;;
    *:*) refuse 'YATO needs an IPv4 address here, such as 203.0.113.7.' ;;
    0.0.0.0) refuse '0.0.0.0 means every address of this server. Type the one that people use.' ;;
  esac || return
  [ -z "$(printf '%s\n' "$value" | no_address)" ] || refuse "$value isn't an address. One looks like 203.0.113.7."
}

# Prints the first line that is neither an IPv4 address nor a network such as
# 10.0.0.0/8. Reads them as the site does (packages/contract/src/networks.ts).
no_address() {
  _byte='(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])'
  grep -m 1 -vxE "$_byte(\.$_byte){3}(/(3[0-2]|[12]?[0-9]))?" || true
}

# What this server calls itself.
loopback='localhost|127(\.[0-9]+){3}(/[0-9]+)?|[0:]*:0*1(/128)?'

in_words() { # "a", "a and b" or "a, b and c", from lines
  awk '{ w[NR] = $0 } END { for (i = 1; i <= NR; i++) printf "%s%s", (i == 1 ? "" : i == NR ? " and " : ", "), w[i] }'
}

# ----------------------------------------------------------------- the owner account
# The site's own rules (packages/contract/src/schemas.ts). It has the last word.
check_username() {
  value=$(plain "$1" | tr 'A-Z' 'a-z')
  printf '%s\n' "$value" | grep -qE '^[a-z0-9._]{2,30}$' ||
    refuse 'A username has 2 to 30 characters: a to z, digits, dots and underscores.' || return
  case $value in
    *...*) refuse "A username can't have three dots in a row." ;;
    *[!0-9.]*) ;;
    *[!.]*) case $value in *.*) ;; *) refuse "A username can't be only digits." ;; esac ;;
    *) refuse "A username can't be only dots." ;;
  esac
}

check_email() {
  value=$(plain "$1")
  [ "${#value}" -le 64 ] || refuse 'That e-mail address is too long. The site takes up to 64 characters.' || return
  printf '%s\n' "$value" | grep -qE '^[A-Za-z0-9_%+.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' ||
    refuse "That isn't an e-mail address. One looks like name@school.edu."
}

check_password() { # kept exactly as it was typed
  value=$1
  no_odd_keys "$1" || return
  _length=$(printf '%s' "$1" | wc -m)
  [ "$_length" -ge 6 ] || refuse 'That password is too short. It needs at least 6 characters.' || return
  [ "$_length" -le 128 ] || refuse 'That password is too long. The site takes up to 128 characters.'
}

# ---------------------------------------------------------------------- time zone
check_time_zone() {
  value=$(plain "$1")
  case $value in
    [!A-Z]*|'') ;;
    *//*|*/.*) ;; # the same file, but the site knows only its name
    *)
      if [ ! -d "$YATO_ZONEINFO" ]; then
        # No list to look in, but the site has its own.
        if printf '%s\n' "$value" | grep -qE '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$'; then return 0; fi
      elif [ "$(head -c 4 "$YATO_ZONEINFO/$value" 2> /dev/null)" = TZif ]; then return 0
      fi ;;
  esac
  refuse "This server doesn't know the time zone $value. Use a name such as $(similar_zone "$value")."
}

similar_zone() { # similar_zone <typed>: the one with the same city, or the usual one
  _city=${1##*/} _similar=
  case $_city in
    ''|*[!A-Za-z_-]*) ;;
    *) _similar=$(cd "$YATO_ZONEINFO" 2> /dev/null && find . ! -type d -iname "$_city" |
        sed -n 's|^\./\([A-Z]\)|\1|p' | sort | head -n 1) || true ;; # a small system has no list
  esac
  printf '%s' "${_similar:-Asia/Taipei}"
}

# -------------------------------------------------------------------------- HTTPS
check_tls() { # what goes with who uses the site
  value=$1
  case $1 in files|proxy) return 0 ;; esac
  case "$access $1" in
    'lan internal'|'internet auto'|'both auto') ;;
    *' internal') refuse 'A certificate made on this server is only for the school network. Choose auto, files or proxy.' ;;
    'lan '*) refuse 'Choose internal, files or proxy.' ;;
    *) refuse 'Choose auto, files or proxy.' ;;
  esac
}

check_authority() {
  value=$(plain "$1")
  case $value in
    https://?*|http://?*) ;;
    *) refuse 'That address starts with https://. The authority calls it its ACME directory.' ;;
  esac || return
  check_copied "$1"
}

# One word, as an authority gives out: its address, a key ID or a key. Caddy has a
# use of its own for braces, quotes and backslashes.
check_copied() {
  value=$(plain "$1")
  if printf '%s' "$value" | LC_ALL=C grep -qE '[^!-~]|["`{}\]'; then
    refuse 'There is a space or another odd character in it. Copy it once more.'
  fi
}

check_proxy() { # what TRUSTED_PROXIES takes: one or several, or 127.0.0.1 for one on this server
  _each=$(plain "$1" | tr 'A-Z, ' 'a-z\n\n' | grep .) || true
  value=$(printf '%s' "$_each" | tr '\n' ' ')
  case $value in ''|0.0.0.0) refuse 'Type its address, such as 10.0.0.2.' || return ;; esac
  _others=$(printf '%s\n' "$_each" | grep -vxE "$loopback") || true
  if [ -z "$_others" ]; then value=127.0.0.1; return 0; fi
  # The site trusts one here by itself, but only while nothing else is named.
  [ "$_others" = "$_each" ] ||
    refuse "For the web server here, write gateway instead of $(printf '%s\n' "$_each" | grep -m 1 -xE "$loopback")." || return
  _wrong=$(printf '%s\n' "$_others" | grep -vx gateway | no_address) # YATO's port is open to IPv4 only
  [ -z "$_wrong" ] || refuse "$_wrong isn't an IPv4 address. One looks like 10.0.0.2." || return
  # This server's own address means one here too, and the one that containers know it by
  # means one in a container. A site that has been running with either keeps it, because
  # its web server may send visitors to that address.
  if [ "$value" = "$proxy_address" ]; then return 0; fi
  if own_addresses | grep -qxF -- "$value"; then value=127.0.0.1
  elif on_interface "$value"; then value=gateway
  fi
}

# From the root, also when it was typed from here, and without "..": systemd refuses
# that, and the folder in front of it may go away.
typed_path() { # typed_path <path>
  _path=$(printf '%s' "$1" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
  case $_path in
    '') return 0 ;;
    /*) _path=$_path/ ;;
    '~/'*) _path=$HOME/${_path#??}/ ;;
    *) _path=$PWD/$_path/ ;;
  esac
  case $_path in */../*)
    # A link after the last one stays, because a renewal may lead it elsewhere.
    _end=${_path##*/../}
    _path=$(readlink -m -- "${_path%"$_end"}" 2> /dev/null || true)/$_end ;;
  esac
  printf '%s' "$_path" | sed -e ':again' -e 's|/\.\{0,1\}/|/|' -e 't again' -e 's|\(.\)/$|\1|'
}

a_file() {
  [ -n "$1" ] || refuse "Type the file's path, such as /etc/ssl/judge.pem." || return
  no_odd_keys "$1" || return
  $sudo test -f "$1" || refuse "There is no file $1 on this server."
}

# Root's files too, and the first certificate of the file: the site's own.
of_certificate() { $sudo cat "$value" | openssl x509 -noout "$@" 2> /dev/null; }

# The file with the site's certificate and the ones above it. $usable tells
# that a site would start with it, even if browsers complain.
check_certificate() {
  usable=
  value=$(typed_path "$1")
  a_file "$value" || return
  if ! command -v openssl > /dev/null 2>&1; then return 0; fi
  of_certificate || refuse "$value isn't a certificate. Such a file starts with -----BEGIN CERTIFICATE-----." || return
  usable=1
  certificate_fits
}

certificate_fits() { # browsers take the one in $value for this site, if they know who signed it
  _for=${domain:-$lan_addr}
  _names=$(of_certificate -ext subjectAltName | tr ',' '\n' | sed -n 's/^ *\(DNS\|IP Address\)://p')
  case $_for in *[!0-9.]*) _kind=-checkhost ;; *) _kind=-checkip ;; esac
  if [ -z "$_names" ]; then
    refuse "Browsers refuse this certificate, because it has no \"subject alternative name\". Ask for one that has $_for there."
  elif [ -n "$_for" ] && ! of_certificate "$_kind" "$_for" | grep -q 'does match'; then
    refuse "This certificate isn't for $_for. It is for $(printf '%s\n' "$_names" | head -n 3 | in_words)."
  elif ! of_certificate -checkend 0 > /dev/null; then
    refuse "This certificate expired on $(last_day)."
  fi
}

last_day() { date -d "$(of_certificate -enddate | cut -d= -f2)" '+%-d %B %Y'; } # of the certificate in $value

check_key() { # the key that belongs to $cert
  value=$(typed_path "$1")
  a_file "$value" || return
  if ! command -v openssl > /dev/null 2>&1; then return 0; fi
  if $sudo grep -q ENCRYPTED "$value"; then
    refuse "This key is locked with a password, and YATO can't type it. Make a copy without one: \`${as_root}openssl pkey -in $(shell_word "$value") -out unlocked.key\`"
    return
  fi
  _public=$($sudo cat "$value" | openssl pkey -pubout 2> /dev/null || true)
  [ -n "$_public" ] || refuse "$value isn't a private key. Such a file starts with -----BEGIN PRIVATE KEY-----." || return
  [ "$_public" = "$($sudo cat "$cert" | openssl x509 -noout -pubkey 2> /dev/null)" ] ||
    refuse "This key doesn't belong to that certificate. If the certificate file holds several, the site's own comes first."
}
