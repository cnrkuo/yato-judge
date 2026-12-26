# The settings file, .env.production.

# Compose's env-file format has no escape for a single quote inside single
# quotes, so values are double-quoted and these three characters escaped.
escape_env() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\$/$$/g'
}

# get_env reads both the installer's quoted lines and prod.sh's unquoted ones.
get_env() {
  _line=$($sudo grep -m 1 "^$1=" "$env_file" 2> /dev/null || true)
  [ -n "$_line" ] || return 0
  _val=${_line#*=}
  case $_val in
    \"*\") _val=${_val#\"}; _val=${_val%\"} ;;
  esac
  printf '%s' "$_val" | awk '
    { v=$0; out=""; i=1; n=length(v)
      while (i <= n) { c=substr(v,i,1); i++
        if (c=="\\") { if (i <= n) { out=out substr(v,i,1); i++ } else out=out c }
        else if (c=="$" && substr(v,i,1)=="$") { out=out "$"; i++ }
        else out=out c }
      printf "%s", out }
  '
}

set_env() {
  _key=$1 _value=$2
  _line="$_key=\"$(escape_env "$_value")\""
  _tmp=$(mktemp)
  if [ -f "$env_file" ] && $sudo grep -q "^$_key=" "$env_file"; then
    $sudo cat "$env_file" | KEY=$_key LINE=$_line awk '
      BEGIN { key=ENVIRON["KEY"]; line=ENVIRON["LINE"] }
      index($0, key "=") == 1 { if (!done) { print line; done=1 }; next }
      { print }
    ' > "$_tmp"
  else
    if [ -f "$env_file" ]; then $sudo cat "$env_file" > "$_tmp"; fi
    printf '%s\n' "$_line" >> "$_tmp"
  fi
  $sudo cp "$_tmp" "$env_file"
  rm -f "$_tmp"
}

unset_env() {
  [ -f "$env_file" ] || return 0
  $sudo grep -q "^$1=" "$env_file" || return 0
  _tmp=$(mktemp)
  $sudo cat "$env_file" | awk -v key="$1" 'index($0, key "=") == 1 { next } { print }' > "$_tmp"
  $sudo cp "$_tmp" "$env_file"
  rm -f "$_tmp"
}

# --------------------------------------------------------------------- the answers
load_answers() {
  site_name=$(get_env SITE_NAME)
  access=$(get_env YATO_ACCESS)
  domain=$(get_env YATO_DOMAIN)
  lan_addr=$(get_env YATO_LAN_ADDRESS)
  public_addr=$(get_env YATO_PUBLIC_ADDRESS)
  tls_mode=$(get_env YATO_TLS)
  acme_ca=$(get_env YATO_ACME_CA)
  eab_kid=$(get_env YATO_EAB_KID)
  eab_hmac=$(get_env YATO_EAB_HMAC)
  cert=$(get_env YATO_CERT)
  key=$(get_env YATO_KEY)
  proxy_address=$(get_env TRUSTED_PROXIES)
  time_zone=$(get_env SITE_TIMEZONE)
  owner_username=$(get_env YATO_OWNER_USERNAME)
  owner_email=$(get_env YATO_OWNER_EMAIL)
  if [ -n "$access" ]; then return 0; fi
  if [ "$site_state" = installed ]; then
    # Set up by hand. What it says about the web server in front still counts.
    [ -z "$proxy_address" ] || tls_mode=proxy
  else
    # Only prod.sh wrote this file: its values are nobody's answers.
    site_name= time_zone=
  fi
}

save_answers() {
  set_env SITE_NAME "$site_name"
  [ "$(get_env SITE_TIMEZONE)" = "$time_zone" ] || set_env SITE_TIMEZONE "$time_zone"
  set_env YATO_ACCESS "$access"
  set_env YATO_DOMAIN "$domain"
  set_env YATO_LAN_ADDRESS "$lan_addr"
  if [ "$access" = lan ]; then
    unset_env YATO_PUBLIC_ADDRESS
  else
    set_env YATO_PUBLIC_ADDRESS "$public_addr"
  fi

  # Until the account exists, so that an install that stops goes on with it.
  if [ -n "$owner_username" ] && [ -n "$owner_email" ]; then
    set_env YATO_OWNER_USERNAME "$owner_username"
    set_env YATO_OWNER_EMAIL "$owner_email"
  fi

  set_env YATO_TLS "$tls_mode"
  if [ "$tls_mode" = auto ]; then set_env YATO_ACME_CA "$acme_ca"; else unset_env YATO_ACME_CA; fi
  if [ "$tls_mode" = auto ] && [ -n "$eab_kid" ]; then
    set_env YATO_EAB_KID "$eab_kid"
    set_env YATO_EAB_HMAC "$eab_hmac"
  else
    unset_env YATO_EAB_KID
    unset_env YATO_EAB_HMAC
  fi
  if [ "$tls_mode" = files ]; then
    set_env YATO_CERT "$cert"
    set_env YATO_KEY "$key"
  else
    unset_env YATO_CERT
    unset_env YATO_KEY
  fi
  if [ "$tls_mode" = proxy ]; then unset_env COMPOSE_PROFILES; else set_env COMPOSE_PROFILES caddy; fi
  case $tls_mode/$proxy_address in
    proxy/127.*|proxy/localhost|[!p]*)
      set_env WEB_BIND 127.0.0.1
      unset_env TRUSTED_PROXIES ;;
    *)
      set_env WEB_BIND 0.0.0.0
      set_env TRUSTED_PROXIES "$proxy_address" ;;
  esac
}
