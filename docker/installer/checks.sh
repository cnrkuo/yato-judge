# What this server is.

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
