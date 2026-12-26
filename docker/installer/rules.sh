# The rules for answers. Each check_… leaves the cleaned answer in $value, or
# says in $why what is wrong with it.

refuse() { why=$1; return 1; }

# Without the spaces around it. A Chinese keyboard left on types letters,
# digits and signs that are twice as wide; here they count like plain ones.
plain() {
  printf '%s' "$1" | sed \
    -e 'y|０１２３４５６７８９．。｡＠：／－＿　|0123456789...@:/-_ |' \
    -e 'y|ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺ|ABCDEFGHIJKLMNOPQRSTUVWXYZ|' \
    -e 'y|ａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ|abcdefghijklmnopqrstuvwxyz|' \
    -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

no_odd_keys() {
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
    refuse "This server doesn't have the address $value. It has $(own_addresses | in_words)."
}

check_address() { # any address: behind a router, this server doesn't know its own
  value=$(bare_address "$1")
  case $value in
    '') refuse 'Type an address, such as 203.0.113.7.' ;;
    *:*) refuse 'YATO needs an IPv4 address here, such as 203.0.113.7.' ;;
  esac || return
  printf '%s\n' "$value" | awk -F. '
    NF != 4 { exit 1 }
    { for (i = 1; i <= 4; i++) if ($i !~ /^[0-9]+$/ || length($i) > 3 || $i + 0 > 255) exit 1 }
  ' || refuse "$value isn't an address. One looks like 203.0.113.7."
}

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
    [!A-Z]*|*..*|'') ;;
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
        sed -n 's|^\./\([A-Z]\)|\1|p' | sort | head -n 1) ;;
  esac
  printf '%s' "${_similar:-Asia/Taipei}"
}

# -------------------------------------------------------------------------- HTTPS
check_tls() { # what goes with who uses the site
  value=$1
  case "$access $1" in
    *' files'|*' proxy'|'lan internal'|'internet auto'|'both auto') ;;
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
  esac
}

check_proxy() { # what TRUSTED_PROXIES takes
  value=$(plain "$1")
  if [ "$value" = localhost ]; then return 0; fi
  if [ -z "$value" ] || printf '%s\n' "$value" | tr ', ' '\n\n' | grep . |
    grep -qvE '^(gateway|([0-9]{1,3}\.){3}[0-9]{1,3}(/[0-9]{1,2})?|[0-9a-f]*:[0-9a-f:.]*(/[0-9]{1,3})?)$'; then
    refuse 'Type its address, such as 10.0.0.2.'
  fi
}

typed_path() { # typed_path <path>: from the root, also when it was typed from here
  _path=$(printf '%s' "$1" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
  case $_path in
    /*|'') printf '%s' "$_path" ;;
    '~/'*) printf '%s/%s' "$HOME" "${_path#??}" ;;
    *) printf '%s/%s' "$PWD" "${_path#./}" ;;
  esac
}

a_file() {
  [ -n "$1" ] || refuse "Type the file's path, such as /etc/ssl/judge.pem." || return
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
    refuse "This key is locked with a password, and YATO can't type it. Make a copy without one: \`${as_root}openssl pkey -in $value -out unlocked.key\`"
    return
  fi
  _public=$($sudo cat "$value" | openssl pkey -pubout 2> /dev/null || true)
  [ -n "$_public" ] || refuse "$value isn't a private key. Such a file starts with -----BEGIN PRIVATE KEY-----." || return
  [ "$_public" = "$($sudo cat "$cert" | openssl x509 -noout -pubkey 2> /dev/null)" ] ||
    refuse "This key doesn't belong to that certificate. If the certificate file holds several, the site's own comes first."
}
