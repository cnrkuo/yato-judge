#!/bin/sh
# The settings file and prod.sh --env-only.
set -eu
. "$(dirname "$0")/harness.sh"

# ------------------------------------------------------------------------ set_env
odd_site_name() {
  printf 'services:\n  web:\n    image: busybox\n' > "$tmp/base.yaml"
  (
    . "$tmp/lib.sh"
    sudo=
    env_file=$tmp/odd.env
    rm -f "$env_file"
    printf 'POSTGRES_PASSWORD=t\n' > "$env_file"
    set_env SITE_NAME '北一女 "Judge" $1 it'"'"'s # \x'
  ) &&
    docker compose -f "$tmp/base.yaml" --env-file "$tmp/odd.env" config --environment |
      grep -qxF 'SITE_NAME=北一女 "Judge" $1 it'"'"'s # \x'
}

secrets_untouched() {
  printf '%s\n' POSTGRES_PASSWORD=a RABBITMQ_PASSWORD=b SESSION_SECRET=c \
    PROXY_SECRET=d JUDGE_TOKEN=e > "$tmp/secret.env"
  sed -n '/^POSTGRES_PASSWORD=\|^RABBITMQ_PASSWORD=\|^SESSION_SECRET=\|^PROXY_SECRET=\|^JUDGE_TOKEN=/p' \
    "$tmp/secret.env" > "$tmp/secret.before"
  (
    . "$tmp/lib.sh"
    sudo=
    env_file=$tmp/secret.env
    set_env SITE_NAME x
    set_env YATO_ACCESS lan
    unset_env SESSION_SECRET
  ) || return 1
  sed -n '/^POSTGRES_PASSWORD=\|^RABBITMQ_PASSWORD=\|^SESSION_SECRET=\|^PROXY_SECRET=\|^JUDGE_TOKEN=/p' \
    "$tmp/secret.env" | grep -v '^SESSION_SECRET=' > "$tmp/secret.after"
  grep -v '^SESSION_SECRET=' "$tmp/secret.before" | diff - "$tmp/secret.after"
}

ok "set_env: an odd site name, reaches Compose exactly" odd_site_name
ok "set_env: leaves the secrets alone" secrets_untouched

# ------------------------------------------------------------------ prod.sh --env-only
prod_env_only() {
  new_case env-only
  env CALLS="$c/calls" CASE="$c" ENV_FILE="$c/env" PATH="$fake:/usr/bin:/bin" \
    sh docker/prod.sh --env-only &&
    [ -s "$c/env" ] && grep -q 'docker volume ls' "$c/calls" && ! grep -q 'compose' "$c/calls"
}

ok "prod.sh: --env-only, writes the file and starts nothing" prod_env_only

# ------------------------------------------------------------- unattended installs
# What version 0.4 wrote for these commands. An unattended install that works
# today has to give the same site tomorrow.
certificates_in "$tmp"
settings_kept() { # settings_kept <file in settings/>: this case's file has the same lines
  sed -e '/^#/d' -e '/^$/d' -e "s|$c|CASE|g" \
    -e 's/^\(POSTGRES_PASSWORD\|RABBITMQ_PASSWORD\|SESSION_SECRET\|PROXY_SECRET\|JUDGE_TOKEN\)=.*/\1=secret/' \
    "$c/opt/yato/.env.production" | LC_ALL=C sort | diff "docker/installer/test/settings/$1.env" -
}
unattended() { # unattended <file in settings/> <installer arguments…>
  file=$1; shift
  new_case "unattended-$file"
  mkdir -p "$c/srv"
  cp "$tmp/address.crt" "$c/srv/a.crt"
  cp "$tmp/address.key" "$c/srv/a.key"
  install --yes "$@" && settings_kept "$file"
}
with_eab_key() ( YATO_EAB_HMAC=s3cret; export YATO_EAB_HMAC; "$@" )

ok "unattended: school network by address, as in 0.4" \
  unattended school-address --site-name Test --access lan --tls internal
ok "unattended: school network by name, as in 0.4" \
  unattended school-name --site-name 'Lab "1" $x' --access lan --domain judge.school.edu --tls internal
ok "unattended: internet with Let's Encrypt, as in 0.4" \
  unattended internet --site-name Test --access internet --domain judge.example.edu.tw --tls auto
ok "unattended: both, with another authority and its key, as in 0.4" with_eab_key \
  unattended both-other-authority --site-name Test --access both --domain judge.example.edu.tw --tls auto \
  --acme-ca https://acme.test/directory --eab-kid kid1
certificate_files() {
  unattended school-certificate-files --site-name Test --access lan --tls files \
    --cert "$tmp/cases/unattended-school-certificate-files/srv/a.crt" \
    --key "$tmp/cases/unattended-school-certificate-files/srv/a.key"
}
ok "unattended: certificate files, as in 0.4" certificate_files
ok "unattended: another web server here, as in 0.4" \
  unattended behind-server-here --site-name Test --access lan --tls proxy --proxy-address 127.0.0.1
ok "unattended: another web server elsewhere, as in 0.4" \
  unattended behind-server-elsewhere --site-name Test --access lan --tls proxy --proxy-address 10.0.0.2

exit "$failed"
