# HTTPS: the Caddyfile and the certificate files.

render_caddyfile() {
  _site=${domain:-$lan_addr}
  [ -n "$_site" ] || die 'no domain or LAN address to serve'
  _web=$(get_env WEB_PORT)
  _upload=$(get_env MAX_UPLOAD_MB)

  {
    if [ "$tls_mode" = internal ]; then printf '\tskip_install_trust\n'; fi
    # A browser that opens an address doesn't name it, and behind a router Caddy
    # can't tell either which one was meant.
    if [ -z "$domain" ]; then printf '\tdefault_sni %s\n' "$_site"; fi
    if [ "$tls_mode" = auto ] && [ -n "$acme_ca" ]; then
      printf '\tacme_ca %s\n' "$acme_ca"
      if [ -n "$eab_kid" ]; then
        printf '\tacme_eab {\n\t\tkey_id %s\n\t\tmac_key {env.YATO_EAB_HMAC}\n\t}\n' "$eab_kid"
      fi
    fi
  } > "$work/options"
  if [ -s "$work/options" ]; then printf '{\n%s\n}\n\n' "$(cat "$work/options")"; fi

  if [ "$tls_mode" = internal ]; then
    cat <<'EOF'
(authority) {
	handle /yato-ca.crt {
		root * /data/caddy/pki/authorities/local
		rewrite * /root.crt
		file_server
	}
}

EOF
  fi

  printf '%s {\n' "$_site"
  case $tls_mode in
    files) printf '\ttls /certs/cert.pem /certs/key.pem\n' ;;
    internal)
      # Browsers try HTTPS first: a computer that trusts the site already gets here.
      printf '\ttls internal\n\timport authority\n\tredir /trust /\n' ;;
  esac
  cat <<EOF
	encode zstd gzip
	request_body {
		max_size ${_upload:-256}MiB
	}
	reverse_proxy 127.0.0.1:${_web:-3000}
}
EOF

  if [ "$tls_mode" = internal ]; then
    cat <<EOF

http://$_site {
	import authority
	handle /trust {
		header Content-Type "text/html; charset=utf-8"
		respond <<HTML
$(trust_page "$_site" | sed 's/^/			/')
			HTML 200
	}
	# In a handle of its own: Caddy runs a bare redir before every handle.
	handle {
		redir https://{host}{uri} permanent
	}
}
EOF
  fi
}

# For someone at a lab computer: what to do so that its browsers trust the site.
trust_page() { # trust_page <name or address of the site>
  cat <<EOF
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Trust $1</title>
<style>
  body { max-width: 42rem; margin: 2.5rem auto; padding: 0 1.25rem; font: 1rem/1.6 system-ui, sans-serif }
  h1 { font-size: 1.6rem; line-height: 1.3 }
  h2 { font-size: 1.15rem; margin-top: 2.5rem }
  li { margin: .75rem 0 }
  textarea { box-sizing: border-box; width: 100%; margin-top: .5rem; padding: .75rem; resize: none; field-sizing: content; font: .875rem/1.5 Consolas, monospace }
</style>
<h1>Let this computer trust the site</h1>
<p>Browsers warn about https://$1 because its certificate was made on the server itself. Two steps, once on each computer, and the warning is gone.</p>
<ol>
  <li>Right-click the Start button and choose <strong>Terminal (Admin)</strong>. On Windows 10 it is called <strong>Windows PowerShell (Admin)</strong>.</li>
  <li><label for="line">Click this line to select it, copy it, paste it there and press Enter:</label>
    <textarea id="line" rows="3" readonly spellcheck="false" onclick="this.select()">curl.exe -sSfo C:\Windows\Temp\yato-ca.crt http://$1/yato-ca.crt; certutil -addstore -f Root C:\Windows\Temp\yato-ca.crt</textarea></li>
</ol>
<p>Then close every browser window and open <a href="https://$1">https://$1</a>.</p>
<h2>macOS, Linux, or all computers at once</h2>
<p><a href="$github/blob/v$version/docs/getting-started.md#lab-computers">The guide</a> has the commands for macOS and Linux, and shows how to do it for a whole lab with Group Policy. They use this file: <a href="/yato-ca.crt" download>yato-ca.crt</a></p>
</html>
EOF
}

write_caddyfile() {
  $sudo mkdir -p "$install_dir/yato/caddy"
  render_caddyfile > "$work/Caddyfile"
  $sudo cp "$work/Caddyfile" "$install_dir/yato/caddy/Caddyfile"
  $sudo chmod 644 "$install_dir/yato/caddy/Caddyfile"
}

resolved_path() { # resolved_path <path>: where it leads, also through folders that only root can read
  _resolved=$($sudo readlink -f "$1" 2> /dev/null || true)
  [ -n "$_resolved" ] || _resolved=$1
  printf '%s\n' "$_resolved"
}

# systemd replaces %n and the like, and in commands $x and backslashes too.
unit_path() { printf '%s' "$1" | sed 's/%/%%/g'; } # as the whole value, where quotes would count
unit_word() { printf '"%s"' "$(unit_path "$1" | sed -e 's/[\\"]/\\&/g' -e 's/\$/$$/g')"; } # in a command

write_units() {
  if [ "$tls_mode" = files ]; then
    # Caddy sees only these two files, not the host directory holding them.
    # install follows symlinks, so the copies get the content they point at.
    $sudo install -d -m 0755 "$install_dir/yato/caddy/certs"
    $sudo install -m 0644 "$cert" "$install_dir/yato/caddy/certs/cert.pem"
    $sudo install -m 0600 "$key" "$install_dir/yato/caddy/certs/key.pem"

    # Directories, not the files: a renewal swaps a live/ symlink for another and writes
    # new archive/ files, and a watch on the symlink keeps following the old target.
    # The service copies the current targets into caddy/certs before reloading Caddy.
    #
    # It waits first. The files arrive one after another, and systemd doesn't notice what
    # changes while the service runs: a new certificate beside the old key would keep Caddy
    # from starting. Without the wait, a folder where a lot changes at once, such as
    # /etc/ssl/certs, also starts it more than five times in ten seconds, and then systemd
    # stops looking for good.
    _watch=
    for _f in "$cert" "$key"; do
      for _d in "$(dirname "$_f")" "$(dirname "$(resolved_path "$_f")")"; do
        _line=PathChanged=$(unit_path "$_d")
        case "
$_watch
" in *"
$_line
"*) ;; *) _watch="$_watch
$_line" ;; esac
      done
    done
    $sudo mkdir -p "$YATO_SYSTEMD_DIR"
    cat > "$work/unit" <<EOF
[Unit]
Description=Reload Caddy when the YATO certificate files change

[Path]${_watch}

[Install]
WantedBy=multi-user.target
EOF
    $sudo cp "$work/unit" "$YATO_SYSTEMD_DIR/yato-tls-reload.path"
    cat > "$work/unit" <<EOF
[Unit]
Description=Reload Caddy with the renewed YATO certificate

[Service]
Type=oneshot
ExecStartPre=/usr/bin/sleep 10
ExecStartPre=/usr/bin/install -m 0644 $(unit_word "$cert") $(unit_word "$install_dir/yato/caddy/certs/cert.pem")
ExecStartPre=/usr/bin/install -m 0600 $(unit_word "$key") $(unit_word "$install_dir/yato/caddy/certs/key.pem")
ExecStart=/usr/bin/docker compose -f $(unit_word "$install_dir/yato/compose.prod.yaml") --env-file $(unit_word "$env_file") exec -T caddy caddy reload --config /etc/caddy/Caddyfile --force
EOF
    $sudo cp "$work/unit" "$YATO_SYSTEMD_DIR/yato-tls-reload.service"
    $sudo chmod 644 "$YATO_SYSTEMD_DIR/yato-tls-reload.path" "$YATO_SYSTEMD_DIR/yato-tls-reload.service"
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
