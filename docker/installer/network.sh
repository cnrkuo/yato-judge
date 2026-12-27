# Addresses, public DNS and who may issue a certificate.

# ---------------------------------------------------------------------- downloads
# Debian comes with wget only. The installer adds curl together with Docker.
fetch() { # fetch <seconds> <url> [<header>]: its content. Returns 2 when the server doesn't have it
  if command -v curl > /dev/null 2>&1; then
    # A server that goes quiet is given up after eight seconds, as wget does.
    curl -fsSL --connect-timeout 8 --speed-limit 1 --speed-time 8 --max-time "$1" ${3:+-H "$3"} "$2"
  else
    timeout "$1" wget -qO- -T 8 -t 2 ${3:+--header "$3"} "$2"
  fi || case $? in
    22|8) echo "$2 is not there" >&2; return 2 ;;
    *) echo "$2 did not answer" >&2; return 1 ;;
  esac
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

what_it_has() { _all=$(own_addresses | in_words); printf '%s' "${_all:-none}"; }

public_address() { # fails when nobody can say
  waiting "Looking up this server's address"
  _seen_as=$(fetch 8 "$YATO_MYIP" 2> /dev/null) || _seen_as=
  waited
  check_address "$_seen_as" && printf '%s' "$value"
}

public_ipv6() { # one that lasts and that the internet can reach, if there is any
  ip -6 -o addr show scope global 2> /dev/null | grep -vwE 'temporary|deprecated|tentative|dadfailed' |
    sed -n 's/.* inet6 \([0-9a-fA-F:]*\)\/.*/\1/p' | grep -vi '^f[cd]' | head -n 1
}

on_interface() { ip -o addr show 2> /dev/null | grep -qF " $1/"; }

lent() { # lent <address>: a router gave it out, for a while
  ip -o -4 addr show 2> /dev/null | grep -F " $1/" | grep -qw dynamic
}

private_address() { # one that only works inside a network
  case $1 in 10.*|192.168.*|172.1[6-9].*|172.2?.*|172.3[01].*) ;; *) return 1 ;; esac
}

# ---------------------------------------------------------------------------- DNS
# What the DNS says about the site's name, asked once: the addresses it leads
# to in $leads_to and $leads_to_v6, and in $only_from "<name with the rule>
# <authority>…" when a rule there keeps Let's Encrypt out. $own_dns_only: only
# this server's own DNS was asked.
look_up_name() {
  [ "$looked_up" != "$access $domain" ] || return 0
  looked_up="$access $domain" leads_to= leads_to_v6= only_from= own_dns_only=
  [ -n "$domain" ] || return 0
  waiting "Looking up $domain"
  # The public DNS, because the school's own may answer differently. Where it
  # is blocked, this server's own has to do.
  if [ "$access" = lan ] || ! leads_to=$(addresses A); then
    leads_to=$(own_dns) own_dns_only=1
  fi
  if [ "$access" != lan ]; then
    leads_to_v6=$(addresses AAAA || true)
    only_from=$(caa_allows "$domain" letsencrypt.org || true)
  fi
  waited
}

own_dns() { # the name's addresses in this server's own DNS, on a line each
  timeout 8 getent ahostsv4 "$domain" 2> /dev/null | awk '$1 !~ /^127\./ && !seen[$1]++ { print $1 }'
}

addresses() { # addresses A|AAAA: the name's; fails when the DNS doesn't answer
  _found=$(records "$domain" "$1") || return 1
  # Not the names on the way there.
  printf '%s\n' "$_found" | awk '$1 == 1 || $1 == 28 { print $2 }'
}

this_server() { # this_server <address the name leads to>: visitors arrive here
  if [ "$access" = lan ]; then
    [ "$1" = "$lan_addr" ] || on_interface "$1"
  elif [ "$1" != "$public_addr" ]; then
    # The school's own DNS leads its lab computers to the address inside.
    { [ -n "$own_dns_only" ] || ! private_address "$1"; } && on_interface "$1"
  fi
}

leads_here() { # the name does
  for _record in $leads_to; do
    if this_server "$_record"; then return 0; fi
  done
  return 1
}

# records <name> <type>: as "<number of the type><TAB><data>" lines, from the DNS
# that look_up_name has found. Fails when it doesn't answer.
records() { if [ -n "$own_dns_only" ]; then own_records "$@"; else doh_records "$@"; fi; }

# `host` comes with Ubuntu and Debian. A server without it gets no answer.
own_records() {
  _answer=$(timeout 8 host -W 2 -R 1 -t "$2" "$1." 2>&1) ||
    case $_answer in *'(NXDOMAIN)'*) return 0 ;; *) return 1 ;; esac
  printf '%s\n' "$_answer" | sed -n -e 's/^[^ ]* has CAA record /257\t/p' -e 's/^[^ ]* has IPv6 address /28\t/p'
}

# From the public DNS, whose JSON is parsed without jq.
doh_records() {
  _json=$(fetch 8 "$YATO_DOH?name=$1&type=$2" 'accept: application/dns-json' 2> /dev/null) || return 1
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
        if (q) { v = substr(d, q + 1); sub(/".*$/, "", v); val = v }
        printf "%d %s \"%s\"\n", f[1], f[2], val
      }
    }'
}

caa_set() { # caa_set <name>: normalized records, if the name has a CAA set; fails when the DNS doesn't answer
  _records=$(records "$1" CAA) || return 1
  printf '%s\n' "$_records" | while IFS="$(printf '\t')" read -r _type _data; do
    [ "$_type" = 257 ] || continue
    caa_normalize "$_data"
  done
}

# caa_allows <domain> <issuer>: 0 if ISSUER may issue; otherwise prints
# "<owner> <issuer>..." for the nearest name holding a CAA set.
caa_allows() {
  _name=$1 _issuer=$2
  while :; do
    _set=$(caa_set "$_name") || return 0 # nobody can say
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
