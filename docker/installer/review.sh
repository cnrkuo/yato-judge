# The screen with all the answers. Nothing changes before Enter is pressed here.

# About what there is to download. `release.sh size` tells when it is off.
download_size='1.1 GB'

review() { # returns when the install may start
  introduced=1
  while :; do
    show_review
    if [ -z "$interactive" ]; then return 0; fi
    forget_typing
    ask_line
    [ "$value" != 0 ] || return 0
    change_line "$value"
  done
}

ask_line() { # the number of the line to change, in $value; 0 is Enter
  while :; do
    if [ -n "$blocked" ]; then
      prompt 'Type a number to change a line'
    else
      prompt "Press Enter to $doing, or type a number to change a line"
    fi
    value=$(plain "$line")
    value=${value%[).]}
    case $value in
      '')
        if [ -z "$blocked" ]; then value=0; return 0; fi
        mark bad "Line $blocked needs another answer first." ;;
      [1-9])
        if [ "$value" -le "$last_line" ]; then return 0; fi
        mark bad "Type a number from 1 to $last_line." ;;
      *) mark bad "Type a number from 1 to $last_line." ;;
    esac
  done
}

change_line() {
  _access_was=$access
  case $1 in
    1) ask_site_name ;;
    2) ask_access ;;
    3) ask_address ;;
    4)
      ask_https
      [ "$tls_mode" = proxy ] || look_at_ports > /dev/null ;;
    5) ask_time_zone ;;
    6) ask_owner ;;
  esac
  if [ "$access" = "$_access_was" ]; then return 0; fi
  # On the internet it didn't matter which address the school network uses.
  if [ "$_access_was" = internet ] && [ -z "$f_lan_address" ] && [ -n "$(own_addresses)" ]; then lan_addr=; fi
  find_addresses
  fit_https
}

# ---------------------------------------------------------------------- the screen
row() { # row <number> <name> <answer>
  wrap "$(printf '  %s  %-12s' "$1" "$2")" '                 ' "$3"
}

# Under a row: a remark, more about it, and a DNS record to copy.
remark() { # remark note|warn|bad <text>
  sign "$1"
  wrap "       $_sign " '         ' "$2"
}
more() { wrap '         ' '         ' "$1"; }
record() { say "           $1   $2   $3"; }

show_review() {
  blocked= last_line=5
  say ''
  show_state
  say ''
  row 1 'Site name' "$site_name"
  case $access in
    lan) row 2 'Used from' 'the school network' ;;
    internet) row 2 'Used from' 'the internet' ;;
    both) row 2 'Used from' 'the internet, and lab computers directly' ;;
  esac
  row 3 Address "https://${domain:-$lan_addr}"
  address_remarks
  show_https
  row 5 'Time zone' "$time_zone"
  if [ "$accounts" = no ]; then
    last_line=6
    if [ -n "$owner_username" ]; then
      row 6 Owner "$owner_username ($owner_email)"
    else
      row 6 Owner 'whoever registers first'
      remark warn 'Register right after the install, before anyone else does.'
    fi
  fi
  show_plan
  show_backup
  say ''
}

show_state() { # what is here, and what Enter does
  doing=install
  case $site_state in
    new) say 'Ready to install. Nothing has changed on this server yet.'; return 0 ;;
    unfinished) say 'Ready to finish the install that was stopped.'; return 0 ;;
  esac
  _site=${saved_name:-The site}
  if [ "$site_version" = "$version" ]; then
    if [ -n "$site_runs" ]; then
      doing='apply these settings'
      wrap '' '' "$_site already runs YATO $version."
    else
      doing='start it'
      wrap '' '' "$_site has YATO $version, but it isn't running."
    fi
    return 0
  fi
  doing=upgrade
  if [ -n "$site_version" ]; then
    if [ -n "$site_runs" ]; then _site="$_site runs"; else _site="$_site has"; fi
    wrap '' '' "$_site YATO $site_version. This brings it to $version."
  else
    wrap '' '' "$_site is installed already. This brings it to $version."
  fi
  [ -z "$pinned" ] ||
    mark warn "The settings file holds YATO at $pinned (YATO_TAG). Upgrading removes that line."
}

# ------------------------------------------------------------------- the address
address_remarks() {
  look_up_name
  _settled=
  [ "$(address_now)" != "$saved_address" ] || _settled=1 # it has worked so far
  if ! in_front_here; then
    if [ -n "$domain" ] && [ -z "$leads_to" ]; then
      remark warn "This name doesn't lead anywhere yet. It needs a DNS record with the address of that web server."
    fi
    return 0
  fi

  if [ "$access" != lan ]; then
    public_remarks
  elif [ -n "$domain" ] && [ -z "$_settled" ] && ! leads_here; then
    if [ -n "$leads_to" ]; then _then=change; else _then=add; fi
    remark warn "This name doesn't lead here yet. It needs this record in the school's own DNS:"
    record "$domain" A "$lan_addr"
    more "You can $doing now and $_then the record later."
  fi

  if [ "$access" = internet ]; then return 0; fi
  if ! on_interface "$lan_addr"; then
    if [ -n "$interactive" ]; then _fix='type 3 to change it'; else _fix='change it with --lan-address'; fi
    remark warn "This server doesn't have the address $lan_addr. It has $(what_it_has). If nothing passes visitors on to it, $_fix."
  elif [ -z "$_settled" ] && lent "$lan_addr"; then
    remark warn 'The router lent this server its address and may change it. Ask whoever runs the network for a fixed one.'
  fi
}

in_front_here() { # what visitors reach first runs on this server
  [ "$tls_mode" != proxy ] || [ "$proxy_address" = gateway ] || front_here
}

public_remarks() {
  _others="$leads_to $leads_to_v6"
  if ! leads_here; then
    _others=$leads_to_v6
    _then=change
    _now=$(printf '%s\n' "$leads_to" | in_words)
    if [ -z "$leads_to" ]; then
      _then=add
      _why="This name doesn't lead anywhere yet."
      [ -z "$own_dns_only" ] || _why="This server can't find this name in the DNS."
      remark warn "$_why It needs this DNS record:"
    elif private_address "$_now"; then
      remark warn "This name leads to $_now, which only works inside a school network. It needs this DNS record:"
    else
      remark warn "This name leads to $_now, not to this server. It needs this DNS record:"
    fi
    record "$domain" A "$public_addr"
    _v6=$(public_ipv6)
    if [ -n "$_v6" ] && [ -z "$leads_to_v6" ]; then
      more 'For visitors with IPv6, this one too:'
      record "$domain" AAAA "$_v6"
    fi
    more "You can $doing now and $_then the record later."
  fi
  for _address in $_others; do
    this_server "$_address" ||
      remark warn "This name also leads to $_address, which isn't this server. Remove that record, or some visitors end up there."
  done
  if [ -n "$_settled" ]; then return 0; fi
  if [ -n "$own_dns_only" ] && private_address "$leads_to" && leads_here; then
    remark note "From inside, this name leads here. This server can't look into the public DNS, which needs this record:"
    record "$domain" A "$public_addr"
  fi
  on_interface "$public_addr" ||
    remark warn "This server is behind a router. Forward ports 80 and 443 on it to $lan_addr. At a cloud provider, open both ports in its firewall instead."
  if [ "$access" = both ] && ! own_dns | grep -qxF -- "$lan_addr"; then
    remark note "Lab computers need the same name in the school's own DNS:"
    record "$domain" A "$lan_addr"
  fi
}

# --------------------------------------------------------------------------- HTTPS
show_https() {
  case $tls_mode/$acme_ca in
    internal/*) row 4 HTTPS 'certificate made on this server' ;;
    auto/) row 4 HTTPS "free certificate from Let's Encrypt, renewed by itself" ;;
    auto/*) row 4 HTTPS "certificate from $(authority), renewed by itself" ;;
    files/*) row 4 HTTPS "the certificate in $cert" ;;
    proxy/*)
      _front="the web server at $proxy_address"
      if in_front_here; then _front=${port_holder:-another web server here}; fi
      row 4 HTTPS "$_front takes care of it" ;;
  esac
  if [ "$tls_mode" != proxy ] && [ -n "$port_holder" ]; then
    blocked=4 _users="$port_holder is" _them=it
    if [ -n "$other_holder" ]; then
      _users="$other_holder and $port_holder are" _them=them port_names='ports 80 and 443'
    fi
    remark bad "This needs $port_names, which $_users using."
    more "Turn $_them off in another terminal, then type 4 again. Or type 4 and choose another web server in front."
    return 0
  fi
  if check_https; then return 0; fi
  if [ -z "$fatal" ]; then remark warn "$why"; return 0; fi
  blocked=4
  remark bad "$why"
  if [ "$tls_mode" = files ]; then more 'Type 4 to choose another one.'; else more 'Type 4 to choose another kind.'; fi
}

# ------------------------------------------------------------------ what will happen
show_plan() { # only what applies to this server
  _minutes= _lacks=$(to_install)
  set --
  if [ "$docker_state" = stopped ]; then set -- 'start Docker'; fi
  if [ -n "$_lacks" ]; then set -- "$@" "install $_lacks"; fi
  if ! images_here; then
    if [ "$site_state" = installed ]; then
      set -- "$@" "download YATO $version, up to $download_size${site_runs:+, while the site keeps running}"
    else
      set -- "$@" "download YATO, about $download_size"
      if [ "$docker_state" = missing ]; then _minutes=4; else _minutes=3; fi
    fi
  fi
  if sandbox_restricted; then set -- "$@" "lift an Ubuntu restriction that stops the judge's sandbox"; fi
  if firewall_closed; then set -- "$@" 'open ports 80 and 443 in the firewall'; fi
  if opens_port; then set -- "$@" "open YATO's own port to every network, for the web server in front"; fi
  if [ "$doing" = upgrade ] && [ -n "$site_runs" ]; then set -- "$@" 'take the site offline for about a minute'; fi
  [ $# -gt 0 ] || return 0
  say ''
  say 'This will:'
  for _item in "$@"; do wrap '  - ' '    ' "$_item"; done
  [ -z "$_minutes" ] || say "It takes about $_minutes minutes on a fast connection."
}

# An upgrade can't be undone without one.
show_backup() {
  if [ "$doing" != upgrade ] || [ -z "$interactive" ]; then return 0; fi
  _database=$(container_name postgres)
  say ''
  wrap '' '' 'Back up the database first, because the new version may change it. Run this in another terminal:'
  [ -n "$(own_container postgres)" ] || say "  ${as_root}docker start $_database"
  # It holds the password hashes, so nobody else on the server may read it.
  say "  (umask 077; ${as_root}docker exec $_database pg_dump -U yato -Fc yato > yato.dump)"
}
