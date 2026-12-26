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

cleanup() { [ -z "$downloaded" ] || rm -f "$downloaded"; }

# Whether someone can answer. /dev/tty looks readable even when there is no
# terminal; only opening it tells.
has_terminal() { ( : < "$YATO_TTY" ) 2> /dev/null; }
