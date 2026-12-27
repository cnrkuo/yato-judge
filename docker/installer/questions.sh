# The questions, and the flags that answer them. The answers stay in variables:
# save_answers writes them down after the review screen.

# ----------------------------------------------------------------------- how to ask
intro() { # before the first question
  [ -z "$introduced" ] || return 0
  introduced=1
  forget_typing
  say ''
  say 'Press Enter to accept the answer in [brackets]. You can still change'
  say 'everything before the install starts.'
}

prompt() { # prompt <question> [<answer for Enter>]: what is typed, in $line
  while :; do
    printf '%s%s: ' "$1" "${2:+ [$2]}"
    read_line
    if no_odd_keys "$line"; then break; fi
    mark bad "$why"
  done
  [ -n "$line" ] || line=${2:-}
}

ask() { # ask <question> <answer for Enter> <rule>: until the rule takes the answer
  while :; do
    prompt "$1" "$2"
    if "$3" "$line"; then return 0; fi
    mark bad "$why"
  done
}

pick() { # pick <number for Enter> <choice>…: the chosen number, in $value
  _preset=$1; shift
  _count=0
  for _choice in "$@"; do _count=$((_count + 1)); say "  $_count) $_choice"; done
  while :; do
    prompt Choose "$_preset"
    value=$(plain "$line")
    value=${value%[).]}
    case $value in [1-9]|[1-9][0-9]) if [ "$value" -le "$_count" ]; then return 0; fi ;; esac
    mark bad "Type a number from 1 to $_count."
  done
}

# ask_hidden <question>: what is typed, in $line, spaces kept. Nothing shows from
# this question on until show_typing. What was typed before it, the terminal has
# shown already, as it does with every program.
ask_hidden() {
  if [ -z "$hidden" ]; then
    hidden=1
    stty -echo <&3 2> /dev/null || true
  fi
  printf '%s: ' "$1"
  IFS= read -r line <&3 || interrupted
  say ''
}

# ------------------------------------------------------------------- the questions
ask_site_name() {
  intro
  say ''
  ask 'Site name' "${site_name:-YATO Judge}" check_site_name
  site_name=$value
}

ask_access() { # with the name a site on the internet can't do without
  while :; do
    intro
    say ''
    say 'Who will use the site?'
    case $access in internet) _now=2 ;; both) _now=3 ;; *) _now=1 ;; esac
    pick "$_now" 'People on the school network' 'People on the internet' \
      'Both, with lab computers connecting directly'
    case $value in
      1)
        # From inside, a public name leads to the router.
        if [ "$access" = internet ]; then domain=; fi
        access=lan
        return 0 ;;
      2) _access=internet ;;
      3) _access=both ;;
    esac
    say ''
    if ask_domain; then access=$_access; return 0; fi
  done
}

ask_domain() { # fails when there is none yet
  while :; do
    prompt "Domain name, such as judge.school.edu" "$domain"
    if [ -z "$line" ]; then
      wrap '' '' 'A site on the internet needs a name of its own. Ask your school for one, or choose the school network for now.'
      return 1
    fi
    if check_name "$line"; then domain=$value; return 0; fi
    mark bad "$why"
  done
}

ask_school_address() {
  while :; do
    intro
    say ''
    say 'Which address will people type?'
    set -- # the choices
    _now=1
    for _own in $(own_addresses); do
      set -- "$@" "$_own"
      if [ "$_own" = "$lan_addr" ]; then _now=$#; fi
    done
    [ -z "$domain" ] || _now=$(($# + 1))
    pick "$_now" "$@" "A name in the school's DNS"
    if [ "$value" -le $# ]; then
      eval "lan_addr=\${$value}"
      domain=
      return 0
    fi
    while :; do
      prompt 'Name, such as judge.school.edu' "$domain"
      [ -n "$line" ] || break # back to the choice
      if ! check_school_address "$line"; then mark bad "$why"; continue; fi
      case $value in
        *[!0-9.]*) domain=$value; ask_lab_address ;;
        *) lan_addr=$value domain= ;;
      esac
      return 0
    done
  done
}

ask_lab_address() { # the one a name in the school's DNS leads to
  set --
  _now=1
  for _own in $(own_addresses); do
    set -- "$@" "$_own"
    if [ "$_own" = "$lan_addr" ]; then _now=$#; fi
  done
  # The network may have given this server another one since.
  if [ -n "$lan_addr" ] && ! on_interface "$lan_addr"; then
    set -- "$@" "$lan_addr, which this server doesn't have"
  fi
  if [ $# -gt 1 ]; then
    say ''
    say 'Which address of this server do lab computers use?'
    pick "$_now" "$@"
    eval "lan_addr=\${$value}"
    lan_addr=${lan_addr%%,*}
  elif [ -z "$lan_addr" ]; then
    lan_addr=${1:-}
  fi
}

ask_public_address() {
  say ''
  say "This server's public address can't be looked up."
  ask 'Public address, such as 203.0.113.7' "$public_addr" check_address
  public_addr=$value
}

ask_address() { # line 3 of the review screen
  case $access in
    lan) ask_school_address; return ;;
    both) say ''; ask_domain && ask_lab_address ;;
    internet) say ''; ask_domain ;;
  esac || ask_access
}

ask_https() {
  while :; do
    say ''
    say 'Where does the HTTPS certificate come from?'
    if [ "$access" = lan ]; then
      case $tls_mode in files) _now=2 ;; proxy) _now=3 ;; *) _now=1 ;; esac
      pick "$_now" 'Made on this server. Each lab computer has to trust it once' \
        'My own certificate files' 'Another web server in front of YATO takes care of it'
      case $value in 1) _source=internal ;; 2) _source=files ;; 3) _source=proxy ;; esac
    else
      case $tls_mode$acme_ca in auto?*) _now=3 ;; files*) _now=2 ;; proxy*) _now=4 ;; *) _now=1 ;; esac
      pick "$_now" "Let's Encrypt, free and renewed by itself" 'My own certificate files' \
        'Another authority (ACME)' 'Another web server in front of YATO takes care of it'
      case $value in 1) _source=auto ;; 2) _source=files ;; 3) _source=authority ;; 4) _source=proxy ;; esac
    fi
    say ''
    case $_source in
      auto) acme_ca= eab_kid= eab_hmac= ;;
      files) ask_files || continue ;;
      authority) ask_authority || continue; _source=auto ;;
      proxy)
        ask 'Address of that web server, if it runs elsewhere' "${proxy_address:-127.0.0.1}" check_proxy
        proxy_address=$value ;;
    esac
    tls_mode=$_source
    return 0
  done
}

ask_files() { # Enter without an answer goes back: to the certificate, then out of here
  _old_cert=$cert _old_key=$key
  while :; do
    prompt 'Certificate file, with the whole chain' "$_old_cert"
    if [ -z "$line" ]; then cert= key=; return 1; fi
    if ! check_certificate "$line"; then _old_cert=; mark bad "$why"; continue; fi
    cert=$value
    while :; do
      prompt 'Key file' "$_old_key"
      [ -n "$line" ] || break
      if check_key "$line"; then key=$value; return 0; fi
      _old_key=
      mark bad "$why"
    done
  done
}

ask_authority() { # Enter without an answer goes back
  while :; do
    if [ -n "$acme_ca" ]; then _such=; else _such=', such as https://acme.example.org/directory'; fi
    prompt "Directory address$_such" "$acme_ca"
    [ -n "$line" ] || return 1
    if check_authority "$line"; then break; fi
    mark bad "$why"
  done
  acme_ca=$value
  ask 'Key ID, or just Enter if the authority needs none' "$eab_kid" check_copied
  [ "$value" = "$eab_kid" ] || eab_hmac= # it belongs to the old ID
  eab_kid=$value
  [ -z "$eab_kid" ] || ask_eab_hmac
}

ask_eab_hmac() {
  while :; do
    ask_hidden "HMAC key (hidden)${eab_hmac:+ [keep the saved one]}"
    if ! check_copied "$line"; then mark bad "$why"; continue; fi
    eab_hmac=${value:-$eab_hmac}
    if [ -n "$eab_hmac" ]; then show_typing; return 0; fi
    mark bad 'The authority gives it together with the key ID.'
  done
}

ask_time_zone() {
  intro
  say ''
  ask 'Time zone for contest times' "${time_zone:-Asia/Taipei}" check_time_zone
  time_zone=$value
}

ask_owner() { # everything about the account again: line 6 of the review screen
  say ''
  ask Username "$owner_username" check_username
  owner_username=$value
  ask E-mail "$owner_email" check_email
  owner_email=$value
  ask_password
}

ask_password() { # twice, because nobody sees what they type
  while :; do
    ask_hidden 'Password (hidden, at least 6 characters)'
    if ! check_password "$line"; then mark bad "$why"; continue; fi
    owner_password=$line
    ask_hidden 'The same password again'
    if [ "$line" = "$owner_password" ]; then show_typing; return 0; fi
    mark bad 'The two passwords differ. Type both again.'
  done
}

# Other programs have the ports. A web server can stay, with YATO behind it.
share_ports() {
  _users=${other_holder:+$other_holder and }$port_holder
  if [ -z "$other_holder" ]; then
    _why="Only one program can use $port_names." _keep="Keep $port_holder" _front=it
  else
    _why='Only one program can use each port.' _keep='Keep both' _front=$port_holder
  fi
  # A web server in a container has another way to this server than 127.0.0.1.
  case $port_holder in \"*) _from=gateway ;; *) _from=127.0.0.1 ;; esac
  if [ -z "$interactive" ]; then
    _flags='--tls proxy'
    [ "$_from" = 127.0.0.1 ] || _flags="$_flags --proxy-address $_from"
    trouble "Turn $_users off, or put YATO behind $_front with $_flags."
    return 0
  fi
  say ''
  say "$_why"
  pick 1 "Stop here, to turn $_users off first" "$_keep, and put YATO behind $_front"
  if [ "$value" = 2 ]; then f_tls=proxy proxy_address=$_from; return 0; fi
  how_to_stop "$other_holder"
  how_to_stop "$port_holder"
  say 'Then run the same command again.'
  say 'Nothing has changed on this server.'
  give_up
}

how_to_stop() { # how_to_stop <what has a port>
  case $1 in
    '') ;;
    \"*)
      _app=${1#\"}
      wrap '' '' "If nothing here needs $1, stop it with \`${as_root}docker stop ${_app%\"}\`." ;;
    nginx|apache2|caddy|lighttpd|haproxy|traefik)
      wrap '' '' "If nothing here needs $1, turn it off with \`${as_root}systemctl disable --now $1\`." ;;
    *) say "Turn $1 off." ;;
  esac
}

# ----------------------------------------------------------------------- the flags
flag() { # flag <flag> <rule> <variable>: takes the flag, if it was given and is fine
  eval "_given=\$f_$(printf '%s' "$1" | tr - _)"
  [ -n "$_given" ] || return 0
  if "$2" "$_given"; then eval "$3=\$value"; else trouble "--$1: $why"; fi
}

goes_with() { # goes_with <what it needs> <flag>…: one that was given, but would change nothing
  _needs=$1; shift
  for _flag in "$@"; do
    eval "_given=\$f_$(printf '%s' "$_flag" | tr - _)"
    [ -z "$_given" ] || trouble "--$_flag goes with $_needs."
  done
}

missing() { # missing <flag>…: "--a is missing.", "--a and --b are missing."
  if [ $# = 1 ]; then _are=is; else _are=are; fi
  printf '%s %s missing.' "$(printf '%s\n' "$@" | in_words)" "$_are"
}

stop_if_trouble() {
  [ -n "$troubles" ] || return 0
  say 'Nothing has changed on this server.'
  give_up
}

take_flags() {
  flag site-name check_site_name site_name
  flag access check_access access
  flag lan-address check_address lan_addr
  flag public-address check_address public_addr
  if [ -n "$f_domain" ]; then
    # An address means a site that is opened by it. A short name is fine on a
    # school network, where computers complete it themselves.
    if [ "${f_access:-lan}" = lan ] && check_address "$f_domain"; then
      [ -z "$f_lan_address" ] || [ "$lan_addr" = "$value" ] ||
        trouble '--domain and --lan-address name two different addresses. Give only the one that people type.'
      access=lan lan_addr=$value domain=
    elif check_name "$f_domain" ||
      { [ "$access" = lan ] && printf '%s\n' "$value" | grep -qE '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'; }; then
      domain=$value
    else
      trouble "--domain: $why"
    fi
  fi
  [ "$access" != lan ] || goes_with '--access internet or both' public-address
  flag timezone check_time_zone time_zone
  # Also while the database is off: they count if it turns out to have no accounts.
  if [ "$accounts" != yes ]; then
    flag owner-username check_username owner_username
    flag owner-email check_email owner_email
    if [ -n "$given_password" ]; then
      if check_password "$given_password"; then owner_password=$value; else trouble "YATO_OWNER_PASSWORD: $why"; fi
    fi
  fi
}

fit_https() { # what suited the old answers may not suit the new ones
  if [ -n "$tls_mode" ] && check_tls "$tls_mode"; then return 0; fi
  if [ "$access" = lan ]; then tls_mode=internal; else tls_mode=auto; fi
}

# Whether the site's certificate will work. If not, $why says it, and $fatal
# is set when it couldn't work at all.
check_https() {
  fatal=1
  case $tls_mode in
    auto)
      look_up_name
      if [ -z "$only_from" ] || [ -n "$acme_ca" ]; then return 0; fi
      refuse "${only_from%% *} only allows certificates from $(printf '%s' "${only_from#* }" | tr ' ' '\n' | in_words)." ;;
    files)
      if ! check_certificate "$cert"; then
        # An installed site has been running with it.
        if [ -n "$usable" ] && [ "$(https_now)" = "$saved_https" ]; then fatal=; fi
        return 1
      fi
      check_key "$key" ;;
  esac
}

# These depend on who uses the site and under which address.
take_https_flags() {
  flag tls check_tls tls_mode
  fit_https
  if [ "${f_tls:-$tls_mode}" = "$tls_mode" ]; then # else the kind itself is wrong
    [ "$tls_mode" = files ] || goes_with '--tls files' cert key
    [ "$tls_mode" = proxy ] || goes_with '--tls proxy' proxy-address
    [ "$tls_mode" = auto ] || goes_with '--tls auto' acme-ca
    [ -n "$f_acme_ca$acme_ca" ] || goes_with --acme-ca eab-kid
  fi
  case $tls_mode in
    auto)
      flag acme-ca check_authority acme_ca
      _old_kid=$eab_kid
      flag eab-kid check_copied eab_kid
      [ "$eab_kid" = "$_old_kid" ] || eab_hmac= # it belongs to the old ID
      if check_copied "$given_hmac"; then eab_hmac=${value:-$eab_hmac}; else trouble "YATO_EAB_HMAC: $why"; fi
      if [ -z "$acme_ca" ]; then eab_kid=; fi
      if [ -z "$eab_kid" ]; then eab_hmac=; return 0; fi
      if [ -n "$eab_hmac" ]; then return 0; fi
      if [ -n "$interactive" ]; then say ''; ask_eab_hmac; else trouble "$(missing YATO_EAB_HMAC) The authority gives it together with the key ID $eab_kid."; fi ;;
    files)
      flag cert check_certificate cert
      if [ -n "$cert" ]; then flag key check_key key; fi
      if [ -n "$cert" ] && [ -n "$key" ]; then return 0; fi
      if [ -n "$interactive" ]; then stop_if_trouble; ask_https; return 0; fi
      if [ -z "$f_cert$cert" ]; then set -- --cert; else set --; fi
      if [ -z "$f_key$key" ]; then set -- "$@" --key; fi
      [ $# = 0 ] || trouble "$(missing "$@") A site with its own certificate needs both files." ;;
    proxy)
      flag proxy-address check_proxy proxy_address
      proxy_address=${proxy_address:-127.0.0.1} ;;
  esac
}

# ------------------------------------------------------------------- all together
# A question is asked when its answer isn't saved, given or found out. With
# nobody to ask, everything that is wrong or missing is listed at once.
collect_answers() {
  troubles=
  heading='Checking the answers'
  look_for_accounts
  load_answers
  take_flags
  [ -n "$lan_addr$(own_addresses)" ] ||
    trouble 'This server has no IPv4 address of its own, such as 192.168.10.5. Check its network connection, or name the address that people use with --lan-address.'
  if [ -n "$interactive" ]; then stop_if_trouble; fi

  [ -z "$port_holder" ] || share_ports

  if [ -n "$interactive" ]; then
    [ -n "$site_name" ] || ask_site_name
    [ -n "$access" ] || ask_access
    if [ "$access" != lan ] && [ -z "$domain" ]; then
      say ''
      ask_domain || ask_access
    fi
  else
    site_name=${site_name:-YATO Judge}
    access=${access:-internet}
    if [ "$access" != lan ] && [ -z "$domain$f_domain" ]; then
      trouble "$(missing --domain) A site on the internet needs a name of its own. For one on the school network, use --access lan."
    fi
  fi
  find_addresses
  _before=$troubles
  troubles=
  take_https_flags
  if [ -n "$interactive" ]; then
    stop_if_trouble
  elif [ -z "$troubles" ] && ! check_https && [ -n "$fatal" ]; then
    case $tls_mode in
      auto) trouble "$why Use --tls files with a certificate of your own, or --acme-ca with that authority's directory address." ;;
      files) trouble "$why Name the right files with --cert and --key." ;;
    esac
  fi
  troubles=$troubles$_before

  [ -n "$time_zone" ] || time_zone=$(own_time_zone)
  if [ -z "$time_zone" ]; then
    if [ -n "$interactive" ]; then ask_time_zone; else time_zone=Asia/Taipei; fi
  fi
  # While the database is off, only make_owner can tell whether one is needed.
  if [ "$accounts" = no ]; then find_owner; fi
  stop_if_trouble
}

find_addresses() {
  if [ -z "$lan_addr" ]; then
    lan_addr=$(own_addresses | head -n 1)
    if [ -n "$interactive" ] && [ "$(own_addresses | grep -c .)" -gt 1 ]; then
      case $access/$domain in
        lan/) ask_school_address ;;
        lan/*|both/*) ask_lab_address ;;
      esac
    fi
  fi
  [ "$access" = lan ] || [ -n "$f_public_address" ] || find_public_address
}

find_public_address() {
  _looked_up=$(public_address || true)
  if [ -n "$_looked_up" ]; then
    # What this server sends can take another way than what it gets, so the
    # saved address stays as long as the name leads to it.
    look_up_name
    if [ -z "$public_addr" ] || ! printf '%s\n' "$leads_to" | grep -qxF -- "$public_addr"; then
      public_addr=$_looked_up
    fi
  elif [ -n "$public_addr" ]; then return 0
  elif [ -n "$interactive" ]; then ask_public_address
  else trouble "$(missing --public-address) This server's public address can't be looked up."
  fi
}

owner_known() { [ -n "$owner_username" ] && [ -n "$owner_email" ] && [ -n "$owner_password" ]; }

find_owner() {
  if owner_known; then return 0; fi
  if [ -n "$interactive" ]; then
    say ''
    if [ -n "$owner_username" ] && [ -n "$owner_email" ] && [ -z "$f_owner_username" ]; then
      say "The owner's password isn't saved, so type it once more."
    else
      say 'The owner account manages the whole site. Make yours now.'
    fi
    ask_missing
    return 0
  fi
  if owner_incomplete; then trouble "$why"; fi
}

ask_missing() { # of the owner's three answers. After Enter, each is written down at once
  if [ -z "$owner_username" ]; then ask Username '' check_username; owner_username=$value; keep_owner; fi
  if [ -z "$owner_email" ]; then ask E-mail '' check_email; owner_email=$value; keep_owner; fi
  [ -n "$owner_password" ] || ask_password
}
keep_owner() { [ "$stage" = asking ] || run save_owner; }

# Nobody can be asked, and only some of the three are there. Without any of them,
# whoever registers first becomes the owner.
owner_incomplete() {
  [ -n "$f_owner_username$owner_username$f_owner_email$owner_email$given_password" ] || return 1
  set --
  [ -n "$f_owner_username$owner_username" ] || set -- "$@" --owner-username
  [ -n "$f_owner_email$owner_email" ] || set -- "$@" --owner-email
  [ -n "$given_password" ] || set -- "$@" YATO_OWNER_PASSWORD
  [ $# -gt 0 ] || return 1
  why=$(missing "$@")
  if [ -z "$f_owner_username$f_owner_email$given_password" ]; then
    why="$why The last run stopped before it made the owner account${owner_username:+ $owner_username}, and the password isn't saved."
  else
    why="$why The owner account needs all three: --owner-username, --owner-email and the password in YATO_OWNER_PASSWORD."
  fi
}
