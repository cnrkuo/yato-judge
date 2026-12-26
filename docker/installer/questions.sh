# The questions, and the flags that answer them.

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

configure_site() {
  _default=$(get_env SITE_NAME)
  [ -n "$_default" ] || _default='YATO Judge'
  ask site_name 'Site name' "$_default" site-name
  set_env SITE_NAME "$site_name"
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
