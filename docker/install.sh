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
    for _o in "$@"; do [ "$_given" = "$_o" ] && _valid=1; done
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

configure_access() { :; }
configure_tls() { :; }
write_units() { :; }
finish() { :; }

start_stack() {
  ( cd "$install_dir/yato" && $sudo sh docker/prod.sh )
}

main() {
  parse_flags "$@"
  set_sudo
  check_system
  fetch_bundle
  trap cleanup EXIT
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
