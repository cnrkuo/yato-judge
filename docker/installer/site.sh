# Whether people can use the site, what to do when they can't, and the last screen.

# --------------------------------------------------------------------- the check
# check_site <seconds to wait for a certificate>: comes in the way visitors do.
#   judge_state  ready, silent, starting, stopped
#   dns_state    here, elsewhere, nowhere, also (to other servers too), unknown,
#                gone (the address that people use isn't this server's any more)
#   open_state   yes, untrusted (by this server), refused (by browsers), missing
#                (a certificate), formless (the web server in front shows pages, but
#                YATO refuses every form from it), elsewhere, closed, down (YATO itself)
check_site() {
  address=${domain:-$lan_addr}
  yato=$(command_name)
  check_judge
  _tries=$(($1 / 4)) # it has just started
  while [ "$judge_state" != ready ] && [ "$_tries" -gt 0 ]; do
    _tries=$((_tries - 1))
    sleep 1
    check_judge
  done
  check_dns
  open_state=down
  own_page || return 0
  if [ -z "$address" ]; then open_state=yes; return 0; fi # set up by hand: it isn't in the settings
  open_address
  arrives || dns_state=gone
  case $tls_mode/$dns_state in auto/elsewhere|auto/nowhere|*/gone) return 0 ;; esac # it can't come
  wait_for_certificate "$1"
}

command_name() { # how to call this program later
  _program=$(resolved_path "$install_dir/yato/docker/yato.sh")
  if [ "$(resolved_path "$YATO_BIN/yato")" = "$_program" ]; then
    printf yato
  else
    printf '%ssh %s' "$as_root" "$(shell_word "$_program")"
  fi
}

check_judge() {
  case $(container_state judge) in
    *'health: starting'*) judge_state=starting; return 0 ;;
    *unhealthy*) judge_state=stopped; return 0 ;;
    Up*) judge_state=silent ;;
    *) judge_state=stopped; return 0 ;;
  esac
  # It asks for work all the time, but not while it judges (verdict 10).
  _heard="last_seen_at > now() - interval '30 seconds'"
  _busy='exists (select 1 from submissions where judge_id = judges.id and verdict = 10)'
  _judge=$($sudo docker exec "$(own_container postgres)" psql -U yato -tAc \
    "select 1 from judges where enabled and ($_heard or $_busy) limit 1" 2> /dev/null || true)
  [ "$_judge" != 1 ] || judge_state=ready
}

container_state() { # container_state <service>: such as "Up 2 minutes (healthy)"
  $sudo docker ps -a --filter "label=com.docker.compose.project=$project" \
    --filter "label=com.docker.compose.service=$1" --format '{{.Status}}' 2> /dev/null | head -n 1
}

check_dns() {
  dns_state=here strays=
  [ -n "$domain" ] || return 0
  looked_up= # it may have changed since the questions
  look_up_name
  if [ -z "$leads_to" ]; then
    # The school's DNS may know it when the one this server asks doesn't.
    if [ -n "$own_dns_only" ]; then dns_state=unknown; else dns_state=nowhere; fi
  elif ! in_front_here; then
    return 0 # it leads to the web server in front
  elif ! leads_here && ! moved_here; then
    dns_state=elsewhere
  else
    for _address in $leads_to $leads_to_v6; do
      this_server "$_address" || strays="$strays $_address"
    done
    [ -z "$strays" ] || dns_state=also
  fi
}

moved_here() { # the provider gave this server another address since the install
  [ "$stage" = command ] && [ "$access" != lan ] || return 1
  _saved=$public_addr
  if public_addr=$(public_address) && leads_here; then return 0; fi
  public_addr=$_saved
  return 1
}

own_page() { # YATO's own port answers; $our_page tells its pages from other ones
  _bind=$(get_env WEB_BIND)
  case $_bind in ''|0.0.0.0) _bind=127.0.0.1 ;; esac
  _port=$(get_env WEB_PORT)
  curl -fsS --noproxy '*' --max-time 15 -o "$work/page" "http://$_bind:${_port:-3000}/" 2> /dev/null || return 1
  our_page=$(grep -o '/assets/[A-Za-z0-9._-]*\.js' "$work/page" | head -n 1)
  [ -n "$our_page" ] # or another program has the port
}

browse() { # browse <where it arrives> <path> [<curl option>…]: opens it the way people do
  _at=$1 _path=$2; shift 2
  if in_front_here; then set -- --connect-to "$address:443:$_at:443" "$@"; fi
  curl -sS --noproxy '*' --connect-timeout 8 --max-time 15 "$@" "https://$address$_path" 2> /dev/null
}

visit() { # visit <where it arrives> [<curl option>…]: the page that people get at the address
  _where=$1; shift
  browse "$_where" / -f -o "$work/page" "$@" && grep -qF -- "$our_page" "$work/page"
}

# YATO refuses a form when the web server in front leaves out the site's name or HTTPS,
# or comes from another address than YATO knows. This one is empty, so nothing counts it.
takes_forms() { # takes_forms [<curl option>…]
  [ "$tls_mode" = proxy ] || return 0
  _answer=$(browse 127.0.0.1 /login -o /dev/null -w '%{http_code}' -H "Origin: https://$address" -d '' "$@") || return 0
  [ "$_answer" != 400 ]
}

served_certificate() { # what visitors get, for of_certificate
  if in_front_here; then _at=127.0.0.1; else _at=$address; fi
  timeout 8 openssl s_client -connect "$_at:443" ${domain:+-servername "$domain"} \
    < /dev/null > "$work/served" 2> /dev/null || true
  value=$work/served
}

open_address() {
  fault= open_state=yes
  set --
  if [ "$tls_mode" = internal ]; then
    compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > "$work/ca.crt" 2> /dev/null || true
    set -- --cacert "$work/ca.crt"
  fi
  if visit 127.0.0.1 "$@"; then
    takes_forms "$@" || open_state=formless
    return 0
  fi
  if visit 127.0.0.1 -k; then _curl=0; else _curl=$?; fi
  case $tls_mode/$_curl in
    */0)
      # curl stops at an unknown authority, even when the date is wrong too.
      open_state=untrusted
      served_certificate
      if of_certificate && ! certificate_fits; then open_state=refused fault=$why
      elif ! takes_forms -k; then open_state=formless; fi ;;
    proxy/*) open_state=elsewhere ;;
    auto/35) open_state=missing ;; # somebody is there, and has none to show
    *) open_state=closed ;;
  esac
}

# The visit above can't fail to arrive, because this server visits itself. People
# in the school use $lan_addr. When the network has given this server another
# address, only something that passes them on still brings them here.
arrives() {
  [ "$access" != internet ] && [ -n "$lan_addr" ] && in_front_here || return 0
  if on_interface "$lan_addr"; then return 0; fi
  for _address in ${domain:+$(own_dns)}; do # the school's DNS may know already
    if on_interface "$_address"; then return 0; fi
  done
  visit "$lan_addr" -k
}

# Let's Encrypt looks at the site before it gives a certificate, which takes a
# while. A refusal is in Caddy's log.
wait_for_certificate() { # wait_for_certificate <seconds>
  _left=$1 _told=$step_name
  while [ "$_left" -gt 0 ]; do
    case $open_state in
      missing)
        if find_refusal; then return 0; fi
        if [ -n "$_told" ]; then _told=; now_doing 'Waiting for the certificate'; fi ;;
      closed) [ "$_left" -gt "$(($1 - 10))" ] || return 0 ;; # Caddy has just started
      *) return 0 ;;
    esac
    _left=$((_left - 1))
    sleep 1
    open_address
  done
  [ "$open_state" != missing ] || find_refusal || true
}

# What the authority said when Caddy last gave up, after $asked_at: its kind in
# $refusal and its own words in $sentence.
find_refusal() {
  refusal= sentence=
  # A reload cancels the try that is running, which nobody refused.
  _said=$($sudo docker logs --since "$asked_at" "$(container_name caddy)" 2>&1 |
    grep -F '"msg":"could not get certificate from issuer"' | grep -F "\"identifier\":\"$address\"" |
    grep -vF 'context canceled' | tail -n 1 |
    sed -n -e 's/.*"error":"\(.*\)"}$/\1/' -e 's/\\"/"/g' -e 's|/\.well-known/acme-challenge/[^ :]*||g' \
      -e 's/: see https:[^ ]*//' -e p)
  case $_said in
    '') return 1 ;;
    *urn:ietf:params:acme:error:*' - '*)
      refusal=${_said#*urn:ietf:params:acme:error:}
      sentence=${refusal#* - }
      refusal=${refusal%% *} ;;
    *) refusal=other sentence=$_said ;;
  esac
}

authority() { # who gives the certificate
  _authority=${acme_ca#*://}
  if [ -n "$acme_ca" ]; then printf '%s' "${_authority%%/*}"; else printf "Let's Encrypt"; fi
}

# ------------------------------------------------------------- what keeps people away
# In $problem, to go on after "YATO is installed, but". Fails when nothing does.
find_problem() {
  if [ "$stage" = command ]; then _yet=; else _yet=' yet'; fi
  case $dns_state/$open_state in
    */down) problem="YATO doesn't answer" ;;
    */closed) problem="https://$address doesn't open" ;;
    gone/*) problem="this server doesn't have the address $lan_addr" ;;
    elsewhere/*|nowhere/*) problem="$domain doesn't lead here$_yet" ;;
    also/*) problem="$domain also leads to another server" ;;
    */elsewhere) problem="the web server in front doesn't send visitors here$_yet" ;;
    */formless) problem="nobody can sign in$_yet" ;;
    */missing)
      if [ -n "$refusal" ]; then
        problem="$(authority) gave the site no certificate$_yet"
      else
        problem="the certificate from $(authority) isn't here yet"
      fi ;;
    */refused) problem="browsers refuse the site's certificate" ;;
    unknown/*) problem="this server can't find $domain in the DNS" ;;
    *) problem=; return 1 ;;
  esac
}

explain_problem() { # what to do about it
  say ''
  case $dns_state/$open_state in
    */closed) say "What it says: $yato logs caddy"; return 0 ;;
    gone/*) explain_address ;;
    elsewhere/*|nowhere/*) explain_record ;;
    also/*)
      case $strays in *' '*' '*) _these='these records' ;; *) _these='this record' ;; esac
      wrap '' '' "Some visitors end up there. Remove $_these where the domain is managed:"
      for _address in $strays; do
        case $_address in *:*) say "  $domain   AAAA   $_address" ;; *) say "  $domain   A   $_address" ;; esac
      done
      say ''
      say 'Then check again with:' ;;
    */elsewhere) explain_front ;;
    */formless) explain_forms ;;
    */missing) explain_refusal ;;
    */refused)
      if [ "$tls_mode" = files ]; then
        wrap '' '' "$fault Put a new one at $cert. The site notices within a minute. Then check again with:"
      else
        wrap '' '' "$fault"
        say ''
        if [ "$tls_mode" = auto ] && find_refusal; then explain_refusal; else say 'Then check again with:'; fi
      fi ;;
    unknown/*) explain_record ;;
  esac
  say "  $yato status"
}

explain_address() {
  _has=$(own_addresses | in_words)
  if [ -z "$_has" ]; then
    wrap '' '' 'It has none at all. Check its network cable, then check again with:'
    return 0
  fi
  wrap '' '' "It has $_has. Unless something passes visitors on to it, lab computers can't open the site."
  say ''
  wrap '' '' "Ask whoever runs the network to always give it $lan_addr. Or run the installer again and type 3 to change the address:"
  say "  $(installer_line)"
  say 'Then check again with:'
}

explain_record() {
  if ! in_front_here; then
    wrap '' '' "$domain needs a DNS record with the address of the web server in front. Then check again with:"
    return 0
  fi
  _now=$(printf '%s\n' "$leads_to" | in_words)
  if [ "$access" = lan ]; then
    say "  The school's DNS needs this record:   $domain   A   $lan_addr"
    [ -z "$_now" ] || say "  Today the name answers:               $_now"
    say ''
    wrap '' '' "When it is there, \`nslookup $domain\` on a lab computer must answer $lan_addr. Then check again with:"
    return 0
  fi
  say "  It needs this DNS record:   $domain   A   $public_addr"
  [ -z "$_now" ] || say "  Today the name answers:     $_now"
  if [ -n "$_now" ]; then _change=Change; else _change=Add; fi
  say ''
  wrap '' '' "$_change the record where the domain is managed. If that is Cloudflare, also set the record to \"DNS only\". Then check again with:"
}

explain_refusal() {
  if [ -z "$refusal" ]; then
    wrap '' '' 'The site keeps asking by itself. In a few minutes, check again with:'
    return 0
  fi
  wrap '' '' "It says: \"$sentence\""
  say ''
  case $refusal in
    connection|tls) _fix="It can't reach this server. Ports 80 and 443 must be open from the internet. Behind a router, forward both to $lan_addr. At a cloud provider, open both in its firewall." ;;
    dns) _fix='A new DNS record can take an hour to arrive everywhere.' ;;
    unauthorized) _fix="Another server answered in place of this one. Every DNS record of $domain must lead here, the AAAA ones too. If the domain is at Cloudflare, set the record to \"DNS only\"." ;;
    caa) _fix='The domain only allows other authorities. Ask whoever manages it to allow this one in its CAA record, or run the installer again and choose another kind of certificate.' ;;
    rateLimited) _fix='There were too many tries. The site asks again by itself after that time.' ;;
    *) _fix="The site asks again by itself. Everything it heard is in \`$yato logs caddy\`." ;;
  esac
  wrap '' '' "$_fix Then check again with:"
}

own_port_at() { # where the web server in front finds YATO, in $_at
  _at=$(get_env WEB_BIND)
  case $_at in '') _at=127.0.0.1 ;; 0.0.0.0) _at=$(own_addresses | head -n 1) ;; esac
}

explain_front() { # where the other web server must send visitors
  _port=$(get_env WEB_PORT)
  own_port_at
  say "  Visitors open   https://$address"
  say "  Send them to    http://$_at:${_port:-3000}"
  say ''
  if [ "$_at" = 127.0.0.1 ]; then who_cannot_come; fi
  say 'There are settings to copy for nginx and Caddy:'
  say "$guide#behind-another-web-server"
  say ''
  say 'Then check again with:'
}

who_cannot_come() { # while YATO's own port is open to programs on this server only
  _front=$(port_user 443)
  case $_front in \"*) ;; *) _front= ;; esac # its name is in quotes when it runs in Docker
  if front_here; then
    [ -n "$_front" ] || return 0
    wrap '' '' "$_front has port 443 and runs in Docker, where that address leads nowhere. Run the installer again, type 4 and write gateway:"
    say "  $(installer_line)"
  elif [ -n "$_front" ] || ! in_front_here; then
    wrap '' '' "Only this server itself can open that address. For a web server elsewhere or in a container, set WEB_BIND=0.0.0.0 in $env_file and run the installer again."
  else return 0
  fi
  say ''
}

explain_forms() { # what the other web server must send, and from where
  wrap '' '' 'The web server in front must send YATO the headers Host, X-Forwarded-For and X-Forwarded-Proto. There are settings to copy for nginx and Caddy:'
  say "$guide#behind-another-web-server"
  say ''
  if ! in_front_here; then
    wrap '' '' "YATO believes them only from $proxy_address. If that web server comes from another address, run the installer again and type 4 to change it:"
    say "  $(installer_line)"
    own_port_at
    wrap '' '' "On that web server, \`ip route get $_at\` shows the address after src. For one on this server, type 127.0.0.1, or gateway if it runs in a container."
    say ''
  fi
  say 'Then check again with:'
}

# ---------------------------------------------------------------- the end of the install
finish() {
  step 'Checking the site' "The site doesn't work"
  check_site 60
  [ "$open_state" != down ] || step_failed "YATO started, but it doesn't answer. What it says: \`$yato logs web\`"
  case $judge_state in
    ready) ;;
    stopped) step_failed "The judge has stopped again. What it says: \`$yato logs judge\`" ;;
    *) step_failed "The judge runs, but the site doesn't hear from it. What it says: \`$yato logs judge\`" ;;
  esac
  [ "$open_state" != closed ] || step_failed "YATO runs, but https://$address doesn't open. What it says: \`$yato logs caddy\`"
  if find_problem; then
    case $dns_state/$open_state in
      here/missing) step_done 'Only the certificate is missing' warn ;;
      here/refused) step_done "Only the certificate doesn't work" warn ;;
      here/formless|unknown/formless) step_done "Only signing in doesn't work yet" warn ;;
      unknown/yes|unknown/untrusted) step_done 'Site and judge work, address unsure' warn ;;
      *) step_done "Only the address doesn't work yet" warn ;;
    esac
  elif [ "$tls_mode" = proxy ]; then
    step_done 'Site and judge work'
  else
    step_done 'Site, certificate and judge work'
  fi
  last_screen
  [ -z "$overtaken" ] || give_up
}

last_screen() {
  guide=$github/blob/v$version/docs/getting-started.md
  # What a site has been running with needs no explanation again.
  _new=
  [ "$(https_now)" = "$saved_https" ] || _new=1
  say ''
  if [ -n "$problem" ]; then
    wrap '' '' "YATO is installed, but $problem."
    explain_problem
    if [ "$accounts" = no ]; then
      say ''
      mark warn "Nobody has an account yet, and whoever registers first owns the site. Register as soon as the site opens: https://$address/register"
    fi
    [ -z "$overtaken" ] || say_overtaken
    [ -z "$_new" ] || say_open_port
    return 0
  fi

  if [ -n "$overtaken" ]; then
    wrap '' '' "YATO is installed, but $(faster)."
  elif [ "$doing" = upgrade ]; then
    wrap '' '' "$site_name is ready, now with YATO $version."
  else
    wrap '' '' "$site_name is ready."
  fi
  say ''
  say "  Address   https://$address"
  [ -z "$owner_made" ] || say "  Sign in   as $owner_username"
  if [ "$accounts" = no ]; then
    say ''
    mark warn "Nobody has an account yet, and whoever registers first owns the site. Register now: https://$address/register"
  fi
  [ -z "$overtaken" ] || say_overtaken
  [ -z "$_new" ] || say_first_time
  if [ "$access" = both ] && ! own_dns | grep -qxF -- "$lan_addr"; then
    say ''
    say "Lab computers need one more record, in the school's own DNS:"
    say "  $domain   A   $lan_addr"
    wrap '' '' "Then \`nslookup $domain\` on one of them must answer $lan_addr. Without it they come in through the router, and accounts can't be tied to them."
  fi
  say ''
  say 'Later, on this server:'
  say "  $yato status   is everything working?"
  say "  $yato help     everything else"
  if [ -n "$owner_made" ] || [ "$accounts" = no ]; then
    say ''
    say 'What to do next: writing the first problem and adding students'
    say "$guide"
  fi
}

# Somebody registered while the installer ran, before it made the owner account.
faster() { printf '%s' "${first_account:-somebody else} registered first and owns the site"; }
say_overtaken() {
  _way='If you know them, they can make you an administrator. If not, remove YATO and install it again:'
  say ''
  if [ -n "$problem" ]; then mark bad "$(faster). $_way"; else wrap '' '' "$_way"; fi
  say "$github/blob/v$version/docs/diving-deeper/operating.md#removing-yato"
}

say_first_time() { # what goes with this kind of certificate
  if [ "$tls_mode" = internal ]; then
    say ''
    case $saved_https in
      *'|internal|'*) _who='Lab computers that already trust this site need nothing new. On any other' ;; # same authority
      *) _who='Each lab computer shows a warning until it trusts this site. On each one' ;;
    esac
    wrap '' '' "$_who, open http://$address/trust and follow the two steps there."
  fi
  if [ "$open_state" = untrusted ]; then
    say ''
    wrap '' '' "This server doesn't know who signed the certificate. Open the address on a lab computer to see whether a warning shows."
  fi
  # Let's Encrypt has been here and proves it. Nobody else does.
  if [ "$access" != lan ] && [ "$tls_mode$acme_ca" != auto ]; then
    say ''
    wrap '' '' "This server can't check whether the internet reaches it. Open the address on a phone, with Wi-Fi off."
  fi
  say_open_port
}

say_open_port() { # YATO's own, for a web server that isn't on this one
  [ "$tls_mode" = proxy ] && [ "$(get_env WEB_BIND)" = 0.0.0.0 ] || return 0
  _port=$(get_env WEB_PORT)
  say ''
  mark warn "Port ${_port:-3000} on this server is open to everyone who can reach it, even with ufw on. Block it in the network for all but that web server."
}
