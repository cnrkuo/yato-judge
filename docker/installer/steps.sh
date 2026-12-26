# What changes the server.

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
