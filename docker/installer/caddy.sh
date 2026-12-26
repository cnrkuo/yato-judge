# HTTPS: the Caddyfile and the certificate files.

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

write_caddyfile() {
  $sudo mkdir -p "$install_dir/yato/caddy"
  render_caddyfile > "$work/Caddyfile"
  $sudo cp "$work/Caddyfile" "$install_dir/yato/caddy/Caddyfile"
  $sudo chmod 644 "$install_dir/yato/caddy/Caddyfile"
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
