# What changes the server.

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

# Ubuntu keeps programs from making a sandbox of their own, which is what the
# judge does with every submission.
sandbox_restricted() {
  case "$os_id $version_id" in 'ubuntu 24.04'|'ubuntu 26.04') ;; *) return 1 ;; esac
  [ ! -e "$YATO_SYSCTL_DIR/99-yato.conf" ]
}

apply_kernel_setting() {
  sandbox_restricted || return 0
  say 'Applying the kernel setting the judge sandbox needs.'
  printf 'kernel.apparmor_restrict_unprivileged_userns = 0\n' |
    $sudo tee "$YATO_SYSCTL_DIR/99-yato.conf" > /dev/null
  $sudo sysctl --system > /dev/null
}

unpack_bundle() {
  $sudo mkdir -p "$install_dir"
  $sudo tar -xzf "$bundle_file" -C "$install_dir"
}

firewall_closed() { # it is on, and doesn't let visitors in yet
  [ "$tls_mode" != proxy ] || return 1
  _rules=$($sudo ufw status 2> /dev/null) || return 1
  case $_rules in *'Status: active'*) ;; *) return 1 ;; esac
  for _port in 80 443; do
    printf '%s\n' "$_rules" | grep -qE "^$_port(/tcp)? +ALLOW +Anywhere" || return 0
  done
  return 1
}

open_firewall() {
  firewall_closed || return 0
  $sudo ufw allow 80/tcp
  $sudo ufw allow 443/tcp
}

# Turning a profile off does not stop the container it started.
remove_caddy() {
  ( cd "$install_dir/yato" &&
    $sudo docker compose -f compose.prod.yaml --env-file .env.production --profile caddy rm -sf caddy > /dev/null 2>&1 ) || true
}

prepare_env() {
  ( cd "$install_dir/yato" && $sudo sh docker/prod.sh --env-only )
}

# How a Compose command starts, for people to paste from any directory.
compose_command() {
  printf '%s' "${sudo:+sudo }docker compose -f $install_dir/yato/compose.prod.yaml --env-file $env_file"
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
