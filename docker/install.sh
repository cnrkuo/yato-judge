#!/bin/sh
# Interactive installer for YATO Judge.
#
#   curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
#
# Asks where the site lives and how it gets HTTPS, installs Docker if needed,
# unpacks the release bundle into /opt/yato and starts the stack. Run it again
# to upgrade or change the answers; it only edits its own keys in
# .env.production, never the generated secrets.
set -eu

# release.sh replaces this line's version when it publishes install.sh.
version=@VERSION@

# Test hooks; every one has the production default.
YATO_OS_RELEASE=${YATO_OS_RELEASE:-/etc/os-release}
YATO_SYSCTL_DIR=${YATO_SYSCTL_DIR:-/etc/sysctl.d}
YATO_SYSTEMD_DIR=${YATO_SYSTEMD_DIR:-/etc/systemd/system}
YATO_RELEASES=${YATO_RELEASES:-https://github.com/cnrkuo/yato-judge/releases/download}
YATO_DOH=${YATO_DOH:-https://cloudflare-dns.com/dns-query}
YATO_MYIP=${YATO_MYIP:-https://api.ipify.org}
YATO_TTY=${YATO_TTY:-/dev/tty}

# Defaults; parse_flags and set_sudo overwrite them.
sudo=
install_dir=/opt/yato
env_file=
bundle=
bundle_file=
downloaded=
upgrade=
yes=
lang=
f_site_name=
f_access=
f_domain=
f_public_address=
f_lan_address=
f_tls=
f_acme_ca=
f_eab_kid=
f_cert=
f_key=
f_proxy_address=
os_id=
version_id=
codename=
access=
domain=
domain_ip=
public_addr=
lan_addr=
tls_mode=
acme_ca=
eab_kid=
eab_hmac=
cert=
key=
proxy_address=

say() { printf '%s\n' "$*" >&2; }
die() { printf 'install: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'USAGE'
usage: install.sh [--dir DIR] [--bundle FILE] [--yes] [question flags]

Questions and their flags:
  --site-name NAME            Display name, default: YATO Judge
  --access internet|lan|both  Who reaches the site, default: internet
  --domain NAME               Public or school DNS name; for lan, the LAN
                              address means no name
  --public-address ADDR       Public address the name points at (detected)
  --lan-address ADDR          LAN address the name points at (detected)
  --tls auto|files|proxy|internal
                              HTTPS: ACME, a kept-current certificate pair,
                              another proxy, or Caddy's own CA
  --acme-ca URL               ACME directory URL, for --tls auto
  --eab-kid ID                External Account Binding key id, for --tls auto
  --cert FILE --key FILE      Certificate chain and key, for --tls files
  --proxy-address ADDR        The proxy that terminates TLS, for --tls proxy

--yes takes every default. Without a readable terminal every answer must
come from its flag. The EAB HMAC is never a flag: it comes from
YATO_EAB_HMAC or its prompt, and is stored in .env.production only.
USAGE
}

parse_flags() {
  while [ $# -gt 0 ]; do
    case $1 in
      --dir) [ $# -ge 2 ] || die '--dir needs a value'; install_dir=$2; shift 2 ;;
      --bundle) [ $# -ge 2 ] || die '--bundle needs a value'; bundle=$2; shift 2 ;;
      --yes) yes=1; shift ;;
      --site-name) [ $# -ge 2 ] || die '--site-name needs a value'; f_site_name=$2; shift 2 ;;
      --access) [ $# -ge 2 ] || die '--access needs a value'; f_access=$2; shift 2 ;;
      --domain) [ $# -ge 2 ] || die '--domain needs a value'; f_domain=$2; shift 2 ;;
      --public-address) [ $# -ge 2 ] || die '--public-address needs a value'; f_public_address=$2; shift 2 ;;
      --lan-address) [ $# -ge 2 ] || die '--lan-address needs a value'; f_lan_address=$2; shift 2 ;;
      --tls) [ $# -ge 2 ] || die '--tls needs a value'; f_tls=$2; shift 2 ;;
      --acme-ca) [ $# -ge 2 ] || die '--acme-ca needs a value'; f_acme_ca=$2; shift 2 ;;
      --eab-kid) [ $# -ge 2 ] || die '--eab-kid needs a value'; f_eab_kid=$2; shift 2 ;;
      --cert) [ $# -ge 2 ] || die '--cert needs a value'; f_cert=$2; shift 2 ;;
      --key) [ $# -ge 2 ] || die '--key needs a value'; f_key=$2; shift 2 ;;
      --proxy-address) [ $# -ge 2 ] || die '--proxy-address needs a value'; f_proxy_address=$2; shift 2 ;;
      --help|-h) usage; exit 0 ;;
      --) shift; break ;;
      -*) die "unknown flag $1; try --help" ;;
      *) die "unexpected argument $1; try --help" ;;
    esac
  done
  [ $# -eq 0 ] || die "unexpected argument $1; try --help"
  env_file=$install_dir/yato/.env.production
}

set_sudo() {
  if [ "$(id -u)" = 0 ]; then
    sudo=
  elif command -v sudo > /dev/null 2>&1; then
    sudo=sudo
  else
    die 'run it as root or install sudo'
  fi
}

field() { sed -n "s/^$1=//p" "$YATO_OS_RELEASE" | head -n 1 | tr -d '"'; }

machine() { uname -m; }

check_system() {
  [ -r "$YATO_OS_RELEASE" ] || die "cannot read $YATO_OS_RELEASE"
  os_id=$(field ID)
  version_id=$(field VERSION_ID)
  codename=$(field VERSION_CODENAME)
  arch=$(machine)
  case "$os_id $version_id $arch" in
    'ubuntu 22.04 x86_64'|'ubuntu 24.04 x86_64'|'ubuntu 26.04 x86_64'|'debian 12 x86_64'|'debian 13 x86_64') ;;
    *) die "unsupported system $os_id $version_id on $arch; supported: Ubuntu 22.04, 24.04, 26.04 and Debian 12, 13 on x86_64" ;;
  esac
}

cleanup() { [ -z "$downloaded" ] || rm -f "$downloaded"; }

fetch_bundle() {
  if [ -n "$bundle" ]; then
    bundle_file=$bundle
  else
    bundle_file=$(mktemp)
    downloaded=$bundle_file
    url="$YATO_RELEASES/v$version/yato-v$version.tar.gz"
    curl -fsSL -o "$bundle_file" "$url" || die "cannot download $url"
  fi
  [ -r "$bundle_file" ] || die "cannot read $bundle_file"
  tar -tzf "$bundle_file" 2> /dev/null | grep -qx 'yato/compose.prod.yaml' ||
    die "$bundle_file is not a YATO bundle"
}

docker_installed() { docker --version > /dev/null 2>&1; }
compose_installed() { docker compose version > /dev/null 2>&1; }

install_docker() {
  keyring=/etc/apt/keyrings/docker.asc
  say "Installing Docker from Docker's apt repository."
  $sudo install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$os_id/gpg" | $sudo tee "$keyring" > /dev/null ||
    die 'cannot download the Docker signing key'
  $sudo chmod a+r "$keyring"
  printf 'deb [arch=amd64 signed-by=%s] https://download.docker.com/linux/%s %s stable\n' \
    "$keyring" "$os_id" "$codename" | $sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
  $sudo apt-get update
  $sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
}

ensure_docker() {
  if ! docker_installed; then
    install_docker
    docker_installed || die 'Docker did not install; see the errors above'
  fi
  compose_installed || die 'Docker Compose is missing; install the package docker-compose-plugin'
}

apply_kernel_setting() {
  case "$os_id $version_id" in
    'ubuntu 24.04'|'ubuntu 26.04')
      say 'Applying the kernel setting the judge sandbox needs.'
      printf 'kernel.apparmor_restrict_unprivileged_userns = 0\n' |
        $sudo tee "$YATO_SYSCTL_DIR/99-yato.conf" > /dev/null
      $sudo sysctl --system > /dev/null
      ;;
  esac
}

unpack_bundle() {
  $sudo mkdir -p "$install_dir"
  $sudo tar -xzf "$bundle_file" -C "$install_dir"
}

prepare_env() {
  ( cd "$install_dir/yato" && $sudo sh docker/prod.sh --env-only )
}

# Whether someone can answer. /dev/tty looks readable even when there is no
# terminal; only opening it tells.
has_terminal() { ( : < "$YATO_TTY" ) 2> /dev/null; }

# How a Compose command starts, for people to paste from any directory.
compose_command() {
  printf '%s' "${sudo:+sudo }docker compose -f $install_dir/yato/compose.prod.yaml --env-file $env_file"
}

# Migrations cannot be undone, so this comes before anything changes.
confirm_backup() {
  say "YATO is already installed in $install_dir; this run brings it to version $version."
  say 'Back up the database first: the new version may change it when it starts.'
  # The dump holds password hashes, so nobody else on the machine may read it.
  say "  (umask 077; $(compose_command) exec -T postgres pg_dump -U yato -Fc yato > yato.dump)"
  if [ -n "$yes" ] || ! has_terminal; then return 0; fi
  say 'Run that in another terminal, then press Enter here. Nothing has changed yet; Ctrl-C stops.'
  IFS= read -r _ < "$YATO_TTY" || die 'stopped; nothing has changed'
}

# ask <var> <prompt> <default> <flag>: a flag wins, then a prompt answer, then
# a default. With --yes a default is taken and a question without one needs
# its flag; without a readable terminal every answer must come from its flag.
ask() {
  _var=$1 _prompt=$2 _default=$3 _flag=$4
  _fname=f_$(printf '%s' "$_flag" | tr '-' '_')
  eval "_given=\${$_fname-}"
  if [ -n "$_given" ]; then eval "$_var=\$_given"; return 0; fi
  if [ -n "$yes" ]; then
    [ -n "$_default" ] || die "no terminal to ask; pass --$_flag"
    eval "$_var=\$_default"
    return 0
  fi
  [ -r "$YATO_TTY" ] || die "no terminal to ask; pass --$_flag"
  while :; do
    if [ -n "$_default" ]; then
      printf '%s [%s]: ' "$_prompt" "$_default" >&2
    else
      printf '%s: ' "$_prompt" >&2
    fi
    _answer=
    IFS= read -r _answer < "$YATO_TTY" || die "no terminal to ask; pass --$_flag"
    if [ -z "$_answer" ]; then
      if [ -n "$_default" ]; then eval "$_var=\$_default"; return 0; fi
      say 'An answer is required.'
      continue
    fi
    eval "$_var=\$_answer"
    return 0
  done
}

# choose <var> <prompt> <default> <flag> <option…>: ask takes numbers or names.
choose() {
  _var=$1 _prompt=$2 _default=$3 _flag=$4
  shift 4
  _fname=f_$(printf '%s' "$_flag" | tr '-' '_')
  eval "_given=\${$_fname-}"
  if [ -n "$_given" ]; then
    _valid=
    for _o in "$@"; do if [ "$_given" = "$_o" ]; then _valid=1; fi; done
    [ -n "$_valid" ] || die "--$_flag must be one of: $*"
    eval "$_var=\$_given"
    return 0
  fi
  if [ -n "$yes" ]; then
    [ -n "$_default" ] || die "no terminal to ask; pass --$_flag"
    eval "$_var=\$_default"
    return 0
  fi
  [ -r "$YATO_TTY" ] || die "no terminal to ask; pass --$_flag"
  while :; do
    _i=0
    for _o in "$@"; do
      _i=$((_i + 1))
      printf '  %d) %s\n' "$_i" "$_o" >&2
    done
    if [ -n "$_default" ]; then
      printf '%s [%s]: ' "$_prompt" "$_default" >&2
    else
      printf '%s: ' "$_prompt" >&2
    fi
    _answer=
    IFS= read -r _answer < "$YATO_TTY" || die "no terminal to ask; pass --$_flag"
    [ -n "$_answer" ] || _answer=$_default
    [ -n "$_answer" ] || { say 'An answer is required.'; continue; }
    _i=0
    for _o in "$@"; do
      _i=$((_i + 1))
      [ "$_answer" = "$_o" ] || [ "$_answer" = "$_i" ] || continue
      eval "$_var=\$_o"
      return 0
    done
    say "Choose one of: $*"
  done
}

# Compose's env-file format has no escape for a single quote inside single
# quotes, so values are double-quoted and these three characters escaped.
escape_env() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\$/$$/g'
}

# get_env reads both the installer's quoted lines and prod.sh's unquoted ones.
get_env() {
  _line=$($sudo grep -m 1 "^$1=" "$env_file" 2> /dev/null || true)
  [ -n "$_line" ] || return 0
  _val=${_line#*=}
  case $_val in
    \"*\") _val=${_val#\"}; _val=${_val%\"} ;;
  esac
  printf '%s' "$_val" | awk '
    { v=$0; out=""; i=1; n=length(v)
      while (i <= n) { c=substr(v,i,1); i++
        if (c=="\\") { if (i <= n) { out=out substr(v,i,1); i++ } else out=out c }
        else if (c=="$" && substr(v,i,1)=="$") { out=out "$"; i++ }
        else out=out c }
      printf "%s", out }
  '
}

set_env() {
  _key=$1 _value=$2
  _line="$_key=\"$(escape_env "$_value")\""
  _tmp=$(mktemp)
  if [ -f "$env_file" ] && $sudo grep -q "^$_key=" "$env_file"; then
    $sudo cat "$env_file" | KEY=$_key LINE=$_line awk '
      BEGIN { key=ENVIRON["KEY"]; line=ENVIRON["LINE"] }
      index($0, key "=") == 1 { if (!done) { print line; done=1 }; next }
      { print }
    ' > "$_tmp"
  else
    if [ -f "$env_file" ]; then $sudo cat "$env_file" > "$_tmp"; fi
    printf '%s\n' "$_line" >> "$_tmp"
  fi
  $sudo cp "$_tmp" "$env_file"
  rm -f "$_tmp"
}

unset_env() {
  [ -f "$env_file" ] || return 0
  $sudo grep -q "^$1=" "$env_file" || return 0
  _tmp=$(mktemp)
  $sudo cat "$env_file" | awk -v key="$1" 'index($0, key "=") == 1 { next } { print }' > "$_tmp"
  $sudo cp "$_tmp" "$env_file"
  rm -f "$_tmp"
}

configure_site() {
  _default=$(get_env SITE_NAME)
  [ -n "$_default" ] || _default='YATO Judge'
  ask site_name 'Site name' "$_default" site-name
  set_env SITE_NAME "$site_name"
}

is_ip() {
  case $1 in
    *[!0-9.]*)
      case $1 in *:*) return 0 ;; *) return 1 ;; esac ;;
    *)
      case $1 in *.*.*.*) return 0 ;; *) return 1 ;; esac ;;
  esac
}

public_address() {
  if [ -n "$f_public_address" ]; then printf '%s\n' "$f_public_address"; return 0; fi
  curl -fsS "$YATO_MYIP" 2> /dev/null
}

lan_address() {
  if [ -n "$f_lan_address" ]; then printf '%s\n' "$f_lan_address"; return 0; fi
  ip route get 1.1.1.1 2> /dev/null | sed -n 's/.* src \([0-9a-fA-F:.]*\).*/\1/p' | head -n 1
}

public_ipv6() {
  ip -6 -o addr show scope global 2> /dev/null |
    sed -n 's/.* inet6 \([0-9a-fA-F:]*\)\/.*/\1/p' | head -n 1
}

on_interface() {
  ip -o addr show 2> /dev/null | grep -qF " $1/"
}

configure_access() {
  domain_ip=
  if [ -n "$f_domain" ] && is_ip "$f_domain"; then
    domain_ip=$f_domain
    f_domain=
    f_access=lan
  fi

  _default=$(get_env YATO_ACCESS)
  [ -n "$_default" ] || _default=internet
  [ -z "$f_access" ] || _default=$f_access
  choose access 'Who reaches the site (internet, lan, both)' "$_default" access internet lan both

  _default=$(get_env YATO_LAN_ADDRESS)
  [ -n "$_default" ] || _default=$(lan_address)
  [ -z "$domain_ip" ] || _default=$domain_ip
  ask lan_addr 'LAN address' "$_default" lan-address

  case $access in
    internet|both)
      _default=$(get_env YATO_PUBLIC_ADDRESS)
      [ -n "$_default" ] || _default=$(public_address || true)
      ask public_addr 'Public address' "$_default" public-address
      ask domain 'Domain name' "$(get_env YATO_DOMAIN)" domain
      ;;
    lan)
      _default=$(get_env YATO_DOMAIN)
      [ -n "$_default" ] || _default=$lan_addr
      ask domain 'Domain name or LAN address' "$_default" domain
      if is_ip "$domain"; then
        lan_addr=$domain
        domain=
      fi
      if [ "$domain" = "$lan_addr" ]; then domain=; fi
      ;;
  esac

  set_env YATO_ACCESS "$access"
  set_env YATO_DOMAIN "$domain"
  set_env YATO_LAN_ADDRESS "$lan_addr"
  if [ "$access" = lan ]; then
    unset_env YATO_PUBLIC_ADDRESS
  else
    set_env YATO_PUBLIC_ADDRESS "$public_addr"
  fi

  print_dns_records
  wait_for_dns
}

print_dns_records() {
  case $access in
    internet|both)
      say "Point $domain at this server in the public DNS:"
      say "  $domain A $public_addr"
      _v6=$(public_ipv6)
      [ -z "$_v6" ] || say "  $domain AAAA $_v6"
      if ! on_interface "$public_addr"; then
        say 'That address is not on any interface here, so forward TCP ports 80 and 443'
        say "from the router to the LAN address $lan_addr."
      fi
      ;;
  esac
  if [ "$access" = both ] || { [ "$access" = lan ] && [ -n "$domain" ]; }; then
    say "In the school's DNS, point the same name at the LAN address:"
    say "  $domain A $lan_addr"
    say "Check from one lab machine: nslookup $domain"
  fi
}

wait_for_dns() {
  case $access in internet|both) ;; *) return 0 ;; esac
  [ -n "$domain" ] || return 0
  if [ -n "$yes" ]; then
    say 'Not waiting for DNS: --yes was given.'
    return 0
  fi
  if ! has_terminal; then
    say 'Not waiting for DNS: there is no terminal to skip the wait from.'
    return 0
  fi
  while :; do
    if [ "$(doh_a "$domain")" = "$public_addr" ]; then return 0; fi
    say "Waiting for $domain to answer $public_addr."
    say 'Press Enter to skip, or press Ctrl-C and re-run with --yes.'
    # Without --foreground, timeout runs the command in a process group of its
    # own, which may not read the terminal.
    if timeout --foreground 10 sh -c 'read -r _' < "$YATO_TTY"; then return 0; fi
  done
}

# A DoH JSON answer as "<type><TAB><data>" lines, parsed without jq.
doh_records() {
  _json=$(curl -fsS -H 'accept: application/dns-json' "$YATO_DOH?name=$1&type=$2" 2> /dev/null) || return 0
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

ask_optional() { # ask_optional <var> <prompt> <default> <flag>: an empty default is an answer
  _var=$1 _prompt=$2 _default=$3 _flag=$4
  _fname=f_$(printf '%s' "$_flag" | tr '-' '_')
  eval "_given=\${$_fname-}"
  if [ -n "$_given" ]; then eval "$_var=\$_given"; return 0; fi
  if [ -n "$yes" ] || [ ! -r "$YATO_TTY" ]; then
    eval "$_var=\$_default"
    return 0
  fi
  printf '%s%s: ' "$_prompt" "${_default:+ [$_default]}" >&2
  _answer=
  IFS= read -r _answer < "$YATO_TTY" || { eval "$_var=\$_default"; return 0; }
  [ -n "$_answer" ] || _answer=$_default
  eval "$_var=\$_answer"
}

ask_secret() { # ask_secret <var> <prompt> <stored>: never a flag, only YATO_EAB_HMAC, a prompt or the stored one
  _var=$1 _prompt=$2 _default=$3
  if [ -n "${YATO_EAB_HMAC:-}" ]; then eval "$_var=\$YATO_EAB_HMAC"; return 0; fi
  if [ -n "$yes" ] || ! has_terminal; then
    [ -n "$_default" ] || die 'no terminal to ask; set YATO_EAB_HMAC'
    eval "$_var=\$_default"
    return 0
  fi
  while :; do
    printf '%s%s: ' "$_prompt" "${_default:+ [keep the stored one]}" >&2
    stty -echo < "$YATO_TTY" 2> /dev/null || true
    IFS= read -r _answer < "$YATO_TTY" || { stty echo < "$YATO_TTY" 2> /dev/null || true; die 'no terminal to ask; set YATO_EAB_HMAC'; }
    stty echo < "$YATO_TTY" 2> /dev/null || true
    printf '\n' >&2
    [ -n "$_answer" ] || _answer=$_default
    if [ -n "$_answer" ]; then eval "$_var=\$_answer"; return 0; fi
    say 'An answer is required.'
  done
}

configure_tls() {
  case $access in
    internet|both) _options='auto files proxy' ;;
    lan) _options='files proxy internal' ;;
  esac
  if [ "$f_tls" = internal ] && [ "$access" != lan ]; then
    die '--tls internal is only for a lan install; use --tls auto or --tls files'
  fi
  _default=$(get_env YATO_TLS)
  case " $_options " in *" $_default "*) ;; *) _default= ;; esac
  if [ -z "$_default" ]; then
    case $access in internet|both) _default=auto ;; *) _default=internal ;; esac
  fi
  choose tls_mode 'HTTPS for the site (auto, files, proxy, internal)' "$_default" tls $_options

  eab_kid= eab_hmac= acme_ca= cert= key= proxy_address=
  case $tls_mode in
    auto)
      ask_optional acme_ca "ACME directory URL (empty for Let's Encrypt)" "$(get_env YATO_ACME_CA)" acme-ca
      if [ -n "$acme_ca" ]; then
        ask_optional eab_kid 'EAB key ID (empty if the authority needs none)' "$(get_env YATO_EAB_KID)" eab-kid
        if [ -n "$eab_kid" ]; then
          # The stored HMAC belongs to the stored key ID.
          _stored=
          [ "$eab_kid" != "$(get_env YATO_EAB_KID)" ] || _stored=$(get_env YATO_EAB_HMAC)
          ask_secret eab_hmac 'EAB HMAC' "$_stored"
        fi
      fi
      if [ -z "$acme_ca" ]; then
        _caa=$(caa_allows "$domain" letsencrypt.org) ||
          die "the CAA record at ${_caa%% *} allows ${_caa#* }, not letsencrypt.org; re-run with --tls auto --acme-ca <its directory URL> (and --eab-kid), or --tls files with a certificate you keep current"
      fi
      set_env YATO_ACME_CA "$acme_ca"
      if [ -n "$eab_kid" ]; then
        set_env YATO_EAB_KID "$eab_kid"
        set_env YATO_EAB_HMAC "$eab_hmac"
      else
        unset_env YATO_EAB_KID
        unset_env YATO_EAB_HMAC
      fi
      unset_env YATO_CERT
      unset_env YATO_KEY
      ;;
    files)
      ask cert 'Certificate chain file' "$(get_env YATO_CERT)" cert
      ask key 'Certificate key file' "$(get_env YATO_KEY)" key
      cert=$(absolute_path "$cert")
      key=$(absolute_path "$key")
      set_env YATO_CERT "$cert"
      set_env YATO_KEY "$key"
      unset_env YATO_ACME_CA
      unset_env YATO_EAB_KID
      unset_env YATO_EAB_HMAC
      ;;
    internal)
      unset_env YATO_ACME_CA
      unset_env YATO_EAB_KID
      unset_env YATO_EAB_HMAC
      unset_env YATO_CERT
      unset_env YATO_KEY
      ;;
    proxy)
      _default=$(get_env TRUSTED_PROXIES)
      [ -n "$_default" ] || _default=127.0.0.1
      ask proxy_address 'Address of the proxy' "$_default" proxy-address
      case $proxy_address in
        127.*|localhost)
          set_env WEB_BIND 127.0.0.1
          unset_env TRUSTED_PROXIES
          ;;
        *)
          set_env WEB_BIND 0.0.0.0
          set_env TRUSTED_PROXIES "$proxy_address"
          ;;
      esac
      # Turning a profile off does not stop the container it started.
      ( cd "$install_dir/yato" &&
        $sudo docker compose -f compose.prod.yaml --env-file .env.production --profile caddy rm -sf caddy > /dev/null 2>&1 ) || true
      unset_env YATO_ACME_CA
      unset_env YATO_EAB_KID
      unset_env YATO_EAB_HMAC
      unset_env YATO_CERT
      unset_env YATO_KEY
      ;;
  esac

  if [ "$tls_mode" = proxy ]; then
    unset_env COMPOSE_PROFILES
  else
    set_env COMPOSE_PROFILES caddy
    set_env WEB_BIND 127.0.0.1
    unset_env TRUSTED_PROXIES
  fi
  set_env YATO_TLS "$tls_mode"

  _dir=$install_dir/yato/caddy
  $sudo mkdir -p "$_dir"
  _tmp=$(mktemp)
  render_caddyfile > "$_tmp"
  $sudo cp "$_tmp" "$_dir/Caddyfile"
  $sudo chmod 644 "$_dir/Caddyfile"
  rm -f "$_tmp"

  if $sudo ufw status 2> /dev/null | grep -q 'Status: active'; then
    $sudo ufw allow 80/tcp
    $sudo ufw allow 443/tcp
  fi
}

render_caddyfile() {
  _site=$domain
  [ -n "$_site" ] || _site=$lan_addr
  [ -n "$_site" ] || die 'no domain or LAN address to serve'
  _port=$(get_env WEB_PORT)
  [ -n "$_port" ] || _port=3000

  if [ "$tls_mode" = internal ]; then
    printf '{\n\tskip_install_trust\n}\n\n'
  elif [ "$tls_mode" = auto ] && [ -n "$acme_ca" ]; then
    printf '{\n\tacme_ca %s\n' "$acme_ca"
    if [ -n "$eab_kid" ]; then
      printf '\tacme_eab {\n\t\tkey_id %s\n\t\tmac_key {env.YATO_EAB_HMAC}\n\t}\n' "$eab_kid"
    fi
    printf '}\n\n'
  fi

  printf '%s {\n' "$_site"
  case $tls_mode in
    files) printf '\ttls /certs/cert.pem /certs/key.pem\n' ;;
    internal) printf '\ttls internal\n' ;;
  esac
  cat <<EOF
  encode zstd gzip

  request_body {
    max_size 256MB
  }

  reverse_proxy 127.0.0.1:$_port
}
EOF

  if [ "$tls_mode" = internal ]; then
    cat <<EOF

http://$_site {
  handle /yato-ca.crt {
    root * /data/caddy/pki/authorities/local
    rewrite * /root.crt
    file_server
  }
  # In a handle of its own: Caddy runs a bare redir before every handle.
  handle {
    redir https://{host}{uri} permanent
  }
}
EOF
  fi
}
absolute_path() { # absolute_path <path>: relative to where the installer was started
  case $1 in
    /*) printf '%s\n' "$1" ;;
    *) printf '%s/%s\n' "$PWD" "${1#./}" ;;
  esac
}

resolved_path() {
  _resolved=$(readlink -f "$1" 2> /dev/null || true)
  [ -n "$_resolved" ] || _resolved=$1
  printf '%s\n' "$_resolved"
}

write_units() {
  unset_env YATO_CERT_DIR
  if [ "$tls_mode" = files ]; then
    # Caddy sees only these two files, not the host directory holding them.
    # install follows symlinks, so the copies get the content they point at.
    $sudo install -d -m 0755 "$install_dir/yato/caddy/certs"
    $sudo install -m 0644 "$cert" "$install_dir/yato/caddy/certs/cert.pem"
    $sudo install -m 0600 "$key" "$install_dir/yato/caddy/certs/key.pem"

    # Directories, not the files: a renewal swaps a live/ symlink for another and writes
    # new archive/ files, and a watch on the symlink keeps following the old target.
    # The service copies the current targets into caddy/certs before reloading Caddy.
    _watch=
    for _f in "$cert" "$key"; do
      for _d in "$(dirname "$_f")" "$(dirname "$(resolved_path "$_f")")"; do
        case "
$_watch
" in *"
PathChanged=$_d
"*) ;; *) _watch="$_watch
PathChanged=$_d" ;; esac
      done
    done
    $sudo mkdir -p "$YATO_SYSTEMD_DIR"
    _tmp=$(mktemp)
    cat > "$_tmp" <<EOF
[Unit]
Description=Reload Caddy when the YATO certificate files change

[Path]${_watch}

[Install]
WantedBy=multi-user.target
EOF
    $sudo cp "$_tmp" "$YATO_SYSTEMD_DIR/yato-tls-reload.path"
    cat > "$_tmp" <<EOF
[Unit]
Description=Reload Caddy with the renewed YATO certificate

[Service]
Type=oneshot
ExecStartPre=/usr/bin/install -m 0644 "$cert" $install_dir/yato/caddy/certs/cert.pem
ExecStartPre=/usr/bin/install -m 0600 "$key" $install_dir/yato/caddy/certs/key.pem
ExecStart=/usr/bin/docker compose -f $install_dir/yato/compose.prod.yaml --env-file $install_dir/yato/.env.production exec -T caddy caddy reload --config /etc/caddy/Caddyfile --force
EOF
    $sudo cp "$_tmp" "$YATO_SYSTEMD_DIR/yato-tls-reload.service"
    $sudo chmod 644 "$YATO_SYSTEMD_DIR/yato-tls-reload.path" "$YATO_SYSTEMD_DIR/yato-tls-reload.service"
    rm -f "$_tmp"
    $sudo systemctl daemon-reload
    $sudo systemctl enable --now yato-tls-reload.path
  else
    $sudo rm -f "$install_dir/yato/caddy/certs/cert.pem" "$install_dir/yato/caddy/certs/key.pem"
    if $sudo test -f "$YATO_SYSTEMD_DIR/yato-tls-reload.path"; then
      $sudo systemctl disable --now yato-tls-reload.path
      $sudo rm -f "$YATO_SYSTEMD_DIR/yato-tls-reload.path" "$YATO_SYSTEMD_DIR/yato-tls-reload.service"
    fi
  fi
}
finish() {
  _addr=$domain
  [ -n "$_addr" ] || _addr=$lan_addr
  say ''
  say 'Register first: the first account becomes the site owner.'
  say "Open https://$_addr/ and create it."
  if [ "$access" = lan ] && [ -n "$domain" ]; then
    say "From one lab machine, nslookup $domain must answer $lan_addr;"
    say 'otherwise students reach the site through the router and IP restriction sees only the router.'
  fi
  if [ "$tls_mode" = internal ]; then
    say ''
    say "The site uses Caddy's own certificate authority. Install its certificate from http://$_addr/yato-ca.crt:"
    say '  Windows: open it, Install Certificate -> Local Machine -> Trusted Root Certification Authorities. For a whole lab, deploy the same file with Group Policy.'
    say '  macOS: open it in Keychain Access and set it to Always Trust.'
    say '  Linux: copy it to /usr/local/share/ca-certificates/yato-ca.crt and run update-ca-certificates.'
  fi
  if [ "$tls_mode" = proxy ] && [ "$(get_env WEB_BIND)" = 0.0.0.0 ]; then
    say "Port $(get_env WEB_PORT) is reachable from every network; keep it behind the proxy at $(get_env TRUSTED_PROXIES)."
  fi
  say ''
  say "Settings live in $env_file; keep that file with your database backups."
}

start_stack() {
  ( cd "$install_dir/yato" && $sudo sh docker/prod.sh ) ||
    die "the site did not start properly; the reason is above. If it names a container, its log says more: $(compose_command) logs --tail 20"
  if [ -n "$upgrade" ] && [ "$tls_mode" != proxy ]; then reload_caddy; fi
}

# Compose replaces a container only when its own settings change, so a Caddy
# that was already running still has the old Caddyfile and certificate files.
reload_caddy() {
  _out=$( cd "$install_dir/yato" && $sudo docker compose -f compose.prod.yaml --env-file .env.production \
    exec -T caddy caddy reload --config /etc/caddy/Caddyfile --force 2>&1 < /dev/null ) && return 0
  say "$_out"
  die 'Caddy refused the new settings and keeps serving the old ones; its message is above'
}

main() {
  parse_flags "$@"
  if [ -f "$env_file" ]; then upgrade=1; fi
  set_sudo
  check_system
  fetch_bundle
  trap cleanup EXIT
  if [ -n "$upgrade" ]; then confirm_backup; fi
  ensure_docker
  apply_kernel_setting
  unpack_bundle
  prepare_env
  configure_site
  configure_access
  configure_tls
  write_units
  start_stack
  finish
}

main "$@"
