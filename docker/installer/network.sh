# Addresses, public DNS and who may issue a certificate.

# ---------------------------------------------------------------------- downloads
# Debian comes with wget only. The installer adds curl together with Docker.
fetch() { # fetch <url> [<header>]: its content
  if command -v curl > /dev/null 2>&1; then
    curl -fsSL --connect-timeout 8 ${2:+-H "$2"} "$1"
  else
    wget -qO- -T 8 -t 2 ${2:+--header "$2"} "$1"
  fi
}

answers() { # answers <url>: somebody is there, whatever they say
  if command -v curl > /dev/null 2>&1; then
    curl -s -o /dev/null --max-time 8 "$1"
  else
    wget -q -O /dev/null -T 8 -t 1 "$1" 2> /dev/null || case $? in 6|8) ;; *) return 1 ;; esac
  fi
}

# ---------------------------------------------------------------------- addresses
own_addresses() { # the ones people could type, on a line each, the usual one first
  {
    ip route get 1.1.1.1 2> /dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p'
    # Not the bridges of Docker and of virtual machines.
    ip -o -4 addr show 2> /dev/null |
      awk '$3 == "inet" && $2 !~ /^(lo|docker|br-|veth|virbr|lxcbr|lxdbr|podman|cni)/ { sub("/.*", "", $4); print $4 }'
  } | awk 'NF && !seen[$0]++'
}

public_address() { # fails when nobody can say
  _seen_as=$(fetch "$YATO_MYIP" 2> /dev/null) && check_address "$_seen_as" && printf '%s' "$value"
}

public_ipv6() {
  ip -6 -o addr show scope global 2> /dev/null |
    sed -n 's/.* inet6 \([0-9a-fA-F:]*\)\/.*/\1/p' | head -n 1
}

on_interface() {
  ip -o addr show 2> /dev/null | grep -qF " $1/"
}

# A DoH JSON answer as "<type><TAB><data>" lines, parsed without jq.
doh_records() {
  _json=$(fetch "$YATO_DOH?name=$1&type=$2" 'accept: application/dns-json' 2> /dev/null) || return 0
  printf '%s' "$_json" | awk '
    function dat(obj,   p, q, c, n, out) {
      p = index(obj, "\"data\":\"")
      if (!p) return ""
      q = substr(obj, p + 8)
      out = ""
      while (length(q)) {
        c = substr(q, 1, 1); q = substr(q, 2)
        if (c == "\\") {
          n = substr(q, 1, 1); q = substr(q, 2)
          out = out n
        } else if (c == "\"") break
        else out = out c
      }
      return out
    }
    {
      s = $0
      while ((p = index(s, "{")) > 0) {
        s = substr(s, p + 1)
        q = index(s, "}")
        if (!q) break
        obj = substr(s, 1, q - 1)
        s = substr(s, q + 1)
        if (match(obj, /"type" *: *[0-9]+/)) {
          t = substr(obj, RSTART, RLENGTH)
          sub(/.*:/, "", t)
          gsub(/[^0-9]/, "", t)
          if (match(obj, /"data" *:/)) print t "\t" dat(obj)
        }
      }
    }'
}

doh_a() {
  doh_records "$1" A | awk -F'\t' '$1 == 1 { print $2; exit }'
}

# One CAA answer, either presentation format or RFC 3597 hex, as "flags tag value".
caa_normalize() {
  DATA=$1 awk '
    function hx(s,   i, c, d, v) {
      v = 0
      for (i = 1; i <= length(s); i++) {
        c = tolower(substr(s, i, 1))
        d = index("0123456789abcdef", c) - 1
        if (d < 0) return -1
        v = v * 16 + d
      }
      return v
    }
    BEGIN {
      d = ENVIRON["DATA"]
      if (substr(d, 1, 2) == "\\#") {
        sub(/^\\# [0-9]+ /, "", d)
        n = split(d, a, " ")
        flags = hx(a[1]); taglen = hx(a[2]); p = 3
        tag = ""
        for (i = 0; i < taglen; i++) { tag = tag sprintf("%c", hx(a[p])); p++ }
        val = ""
        for (i = p; i <= n; i++) val = val sprintf("%c", hx(a[i]))
        printf "%d %s \"%s\"\n", flags, tag, val
      } else {
        split(d, f, " ")
        val = ""
        q = index(d, "\"")
        if (q) { v = substr(d, q + 1); sub(/\".*$/, "", v); val = v }
        printf "%d %s \"%s\"\n", f[1], f[2], val
      }
    }'
}

caa_set() { # caa_set <name>: normalized records, if the name has a CAA set
  doh_records "$1" CAA | while IFS="$(printf '\t')" read -r _type _data; do
    [ "$_type" = 257 ] || continue
    caa_normalize "$_data"
  done
}

# Fails when the domain's DNS keeps Let's Encrypt from giving it a certificate,
# and prints "<name with the rule> <authority it allows>…".
forbidding_rule() {
  [ "$tls_mode$acme_ca" = auto ] && [ -n "$domain" ] || return 0
  caa_allows "$domain" letsencrypt.org
}

# caa_allows <domain> <issuer>: 0 if ISSUER may issue; otherwise prints
# "<owner> <issuer>..." for the nearest name holding a CAA set.
caa_allows() {
  _name=$1 _issuer=$2
  while :; do
    _set=$(caa_set "$_name")
    if [ -n "$_set" ]; then
      _allowed=
      _issuers=
      _constrained=
      while IFS= read -r _rec; do
        [ -n "$_rec" ] || continue
        _tag=${_rec#* }
        _tag=${_tag%% *}
        # issuewild covers wildcard certificates only; this installer asks for none.
        case $_tag in issue) ;; *) continue ;; esac
        _constrained=1
        _value=${_rec#*\"}
        _value=${_value%\"}
        _value=${_value%%;*}
        _value=$(printf '%s' "$_value" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
        [ -n "$_value" ] || continue
        if [ "$_value" = "$_issuer" ]; then _allowed=1; fi
        case " $_issuers " in *" $_value "*) ;; *) _issuers="$_issuers $_value" ;; esac
      done <<EOF
$_set
EOF
      # A set with no issue record leaves every authority free to issue.
      if [ -n "$_allowed" ] || [ -z "$_constrained" ]; then return 0; fi
      printf '%s%s\n' "$_name" "$_issuers"
      return 1
    fi
    case $_name in
      *.*) _name=${_name#*.} ;;
      *) return 0 ;;
    esac
  done
}
