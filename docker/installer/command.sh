# The `yato` command, which stays on the server: /usr/local/bin/yato leads to
# docker/yato.sh in YATO's folder.

yato_command() { # yato_command [<command> [<argument>]…]
  stage=command
  start_up
  _self=$(readlink -f "$0" 2> /dev/null || true)
  case $_self in */yato/docker/yato.sh) install_dir=${_self%/yato/docker/yato.sh} ;; esac
  env_file=$install_dir/yato/.env.production
  case ${1:-help} in
    status) yato_status ;;
    logs) shift; yato_logs "$@" ;;
    help|--help|-h) yato_help ;;
    *) { mark bad "There is no command $1."; say ''; yato_help; } >&2; exit 1 ;;
  esac
}

yato_help() {
  cat <<EOF
yato <command>

  status           is everything working?
  logs [service]   what the site has been saying; -f keeps following
  help             this text

The services are api, web, judge, caddy, postgres and rabbitmq.

To upgrade YATO, or to change the site's name, address, HTTPS or time zone, run
the installer again. It shows today's settings before it changes anything:
  $(installer_line)

The guide:
  $github/blob/v$version/docs/getting-started.md
EOF
}

find_installed() { # the site this command looks after
  become_admin
  [ -z "$no_sudo" ] ||
    die 'This needs administrator rights, and this server has no sudo. Become root with `su -`, then run the same command again.'
  look_for_site
  case $site_state in
    new) die "YATO isn't installed in $install_dir." ;;
    unfinished)
      mark bad 'The install was stopped halfway. To finish it, run the installer again:'
      say "    $(installer_line)"
      exit 1 ;;
  esac
}

# Compose keeps the terminal here: without it, Ubuntu 26.04's sudo wouldn't let a
# Ctrl-C through to all of its programs.
yato_logs() { # yato_logs [-f] [<service>]…
  _services= _follow=
  for _word in "$@"; do
    case $_word in
      -f|--follow) _follow=--follow ;;
      api|web|judge|caddy|postgres|rabbitmq) _services="$_services $_word" ;;
      *) die "The site has no part called $_word. Choose api, web, judge, caddy, postgres or rabbitmq." ;;
    esac
  done
  find_installed
  # shellcheck disable=SC2086 # one word per service
  compose logs --tail 200 $_follow $_services
}

# ---------------------------------------------------------------------------- status
fails() { mark bad "$1"; broken=1; }

yato_status() { # returns 0 only when everything works
  no_input
  broken=
  find_installed
  load_answers
  say "${site_name:+$site_name, }YATO ${site_version:-$version}"
  if [ "$docker_state" != running ]; then
    fails "Docker isn't running, so the site is offline. Start it with:"
    say "    ${as_root}systemctl start docker"
  elif [ -z "$site_runs" ]; then
    fails "The site isn't running. Start it with:"
    say "    ${as_root}sh $(shell_word "$install_dir/yato/docker/prod.sh")"
  else
    [ "$tls_mode" != proxy ] || proxy_address=${proxy_address:-127.0.0.1}
    asked_at=24h
    check_site 0
    ask_again
    show_site
  fi
  [ -z "$broken" ] || exit 1
}

# The name leads here, but there is no certificate. Caddy waits longer after
# every refusal; told to reload, it asks at once. Only for a person: Let's
# Encrypt answers no more than a few tries an hour.
ask_again() {
  case $dns_state/$open_state in here/missing) ;; *) return 0 ;; esac
  [ -n "$live" ] || return 0
  mark note "$address leads here, so the site asks $(authority) for its certificate again. That takes up to a minute."
  asked_at=$(date +%s)
  reload_caddy > /dev/null 2>&1 || true
  check_site 60
}

show_site() {
  guide=$github/blob/v$version/docs/getting-started.md
  if ! find_problem; then
    if [ -z "$address" ]; then
      _port=$(get_env WEB_PORT)
      mark ok "YATO answers on port ${_port:-3000}"
    elif [ "$open_state" = untrusted ]; then
      mark warn "https://$address opens, but this server doesn't know who signed its certificate."
    else
      mark ok "https://$address opens"
    fi
  elif [ "$dns_state" = unknown ] && [ "$open_state" = yes ]; then
    problem=
    if [ "$access" = lan ]; then _must="On a lab computer, \`nslookup $domain\` must answer $lan_addr."; else _must="It must lead to $public_addr."; fi
    mark warn "This server can't find $domain in the DNS. $_must"
  else
    case $problem in
      "$domain "*|https:*) fails "$problem" ;;
      *) fails "$(printf '%s' "$problem" | sed 's/^./\U&/')" ;;
    esac
  fi
  show_certificate
  case $judge_state in
    ready) mark ok 'The judge is ready' ;;
    silent) [ "$open_state" = down ] || fails "The site doesn't hear from the judge. What it says: \`$yato logs judge\`" ;;
    starting) fails 'The judge is still starting' ;;
    stopped) fails "The judge isn't running" ;;
  esac
  _free=$(free_space)
  if [ "$_free" -lt 4882813 ]; then # 5 GB
    mark warn "Only $(gigabytes "$_free") of disk space free. With a full disk, the site stops."
  else
    mark ok "$(gigabytes "$_free") of disk space free"
  fi
  show_newest

  if [ "$open_state" = down ]; then
    say ''
    explain_silence
  elif [ "$judge_state" = starting ] && [ -z "$problem" ]; then
    say ''
    say 'In a minute, check again with:'
    say "  $yato status"
  elif [ -n "$problem" ]; then
    explain_problem
  fi
  if [ "$judge_state" = stopped ]; then
    say ''
    if judge_reason "$($sudo docker logs --tail 20 "$(container_name judge)" 2>&1)"; then
      wrap '' '' "$why"
      say "$github/blob/v$version/docs/$page"
    else
      say "What the judge says: $yato logs judge"
    fi
  fi
  if [ -z "$broken" ] && [ "$tls_mode" = internal ] && [ -s "$work/ca.crt" ]; then
    say ''
    say 'The file yato-ca.crt, which lab computers trust, has this SHA-256:'
    say "  $(sha256sum "$work/ca.crt" | cut -d ' ' -f 1)"
  fi
}

show_certificate() { # behind another web server it is that one's business
  _renews= _what='The certificate'
  case $tls_mode in
    proxy) return 0 ;;
    internal) value=$work/ca.crt _what='The certificate made here' ;;
    auto) served_certificate; _renews=' and renews by itself' ;;
    *) served_certificate ;;
  esac
  if [ -z "$address" ] || [ "$open_state" = refused ] || [ ! -s "$value" ] || ! of_certificate; then return 0; fi
  if of_certificate -checkend 1209600 > /dev/null; then # two weeks
    mark ok "$_what is valid until $(last_day)$_renews"
  elif [ "$tls_mode" = files ]; then
    mark warn "The certificate expires on $(last_day). Put a new one at $cert. The site notices within a minute."
  else
    mark warn "The certificate expires on $(last_day), and no new one came. What Caddy says: \`$yato logs caddy\`"
  fi
}

show_newest() {
  _newest=$(curl -fsS -o /dev/null -w '%{redirect_url}' --connect-timeout 4 --max-time 8 "$github/releases/latest" \
    2> /dev/null | sed -n 's|.*/v\([0-9.]*\)$|\1|p')
  if [ -n "$_newest" ] && newer "$_newest" "${site_version:-$version}"; then
    mark note "YATO $_newest is out. To get it, run the installer again:"
    say "    $(installer_line)"
  fi
}

explain_silence() { # YATO itself doesn't answer
  _port=$(get_env WEB_PORT)
  _port=${_port:-3000}
  if ! port_free "$_port"; then
    wrap '' '' "$(port_user "$_port") is using port $_port, which YATO needs. Turn it off, then start the site with:"
    say "  ${as_root}sh $(shell_word "$install_dir/yato/docker/prod.sh")"
    return 0
  fi
  _part=$(part_in_trouble)
  case $(container_state "$_part") in
    *'health: starting'*) say 'It is still starting. In a minute, check again with:'; say "  $yato status" ;;
    *) say "What it says: $yato logs $_part" ;;
  esac
}

part_in_trouble() { # the first one that isn't well: the others wait for it
  for _first in postgres rabbitmq api; do
    case $(container_state "$_first") in *'(healthy)'*) ;; *) printf '%s' "$_first"; return 0 ;; esac
  done
  printf web
}
