# The last screen.

finish() {
  _addr=$domain
  [ -n "$_addr" ] || _addr=$lan_addr
  say ''
  if [ "$accounts" = no ]; then
    mark warn 'Nobody has an account yet, and whoever registers first owns the site. Register now:'
    say "    https://$_addr/register"
  fi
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
