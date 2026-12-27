# The settings file, .env.production. Reading and changing happen in a private
# copy, which replaces the file in one move.

open_settings() {
  : > "$work/settings"
  if $sudo test -f "$env_file"; then $sudo cat "$env_file" > "$work/settings"; fi
}

save_settings() { # a full disk or a power cut leaves the old file as it was
  { $sudo cp -p "$env_file" "$env_file.new" && # for its owner and mode
    $sudo tee "$env_file.new" < "$work/settings" > /dev/null &&
    $sudo mv "$env_file.new" "$env_file"; } || { $sudo rm -f "${env_file:?}.new"; return 1; }
}

# Compose's env-file format has no escape for a single quote inside single
# quotes, so values are double-quoted and these three characters escaped.
escape_env() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\$/$$/g'
}

get_env() { # get_env <key>: read the way Compose does, also what people wrote by hand
  awk -v key="$1=" '
    index($0, key) == 1 { v = substr($0, length(key) + 1); found = 1 }
    END {
      if (!found) exit
      sub(/^[ \t]+/, "", v)
      quote = substr(v, 1, 1)
      if (quote != "\"" && quote != "\047") {
        sub(/[ \t]+#.*/, "", v)
        sub(/[ \t]+$/, "", v)
        gsub(/\$\$/, "$", v)
        printf "%s", v
        exit
      }
      for (i = 2; i <= length(v); i++) {
        c = substr(v, i, 1)
        if (c == quote) break
        n = substr(v, i + 1, 1)
        if ((c == "\\" && n == quote) || (quote == "\"" &&
            ((c == "\\" && (n == "\\" || n == "$")) || (c == "$" && n == "$")))) { c = n; i++ }
        out = out c
      }
      printf "%s", out
    }' "$work/settings"
}

set_env() { # set_env <key> <value>
  KEY="$1=" LINE="$1=\"$(escape_env "$2")\"" awk '
    index($0, ENVIRON["KEY"]) == 1 { if (!done) print ENVIRON["LINE"]; done = 1; next }
    { print }
    END { if (!done) print ENVIRON["LINE"] }
  ' "$work/settings" > "$work/settings.next"
  mv "$work/settings.next" "$work/settings"
}

unset_env() {
  awk -v key="$1=" 'index($0, key) != 1' "$work/settings" > "$work/settings.next"
  mv "$work/settings.next" "$work/settings"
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
  cert=$(typed_path "$(get_env YATO_CERT)")
  key=$(typed_path "$(get_env YATO_KEY)")
  proxy_address=$(get_env TRUSTED_PROXIES)
  time_zone=$(get_env SITE_TIMEZONE)
  owner_username=$(get_env YATO_OWNER_USERNAME)
  owner_email=$(get_env YATO_OWNER_EMAIL)
  if [ "$site_state" = installed ]; then
    # Set up by hand. What it says about the web server in front still counts.
    if [ -z "$access" ] && [ -n "$proxy_address" ]; then tls_mode=proxy; fi
    if [ "$tls_mode" = proxy ] && front_here; then proxy_address=127.0.0.1; fi
    saved_name=$site_name saved_address=$(address_now) saved_https=$(https_now)
  elif [ -z "$access" ]; then
    # Only prod.sh wrote this file: its values are nobody's answers.
    site_name= time_zone=
  fi
}

# For comparing with what an installed site has been running with.
address_now() { printf '%s|%s|%s' "$access" "$domain" "$lan_addr"; }
https_now() { printf '%s|%s|%s|%s|%s' "$(address_now)" "$tls_mode" "$cert" "$key" "$proxy_address"; }

save_answers() {
  unset_env YATO_TAG # a version held by hand
  unset_env YATO_CERT_DIR # from before 0.4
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

  set_owner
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
  if [ "$tls_mode" != proxy ] || front_here; then
    set_env WEB_BIND 127.0.0.1
    unset_env TRUSTED_PROXIES
  elif [ "$(get_env TRUSTED_PROXIES)" != "$proxy_address" ]; then # else it may be open to fewer, by hand
    set_env WEB_BIND 0.0.0.0
    set_env TRUSTED_PROXIES "$proxy_address"
  fi
}

# What is known about the owner until the account exists, so that an install that
# stops goes on with it. The password is never written down.
set_owner() {
  unset_env YATO_OWNER_USERNAME
  unset_env YATO_OWNER_EMAIL
  if [ "$accounts" = yes ]; then return 0; fi
  [ -z "$owner_username" ] || set_env YATO_OWNER_USERNAME "$owner_username"
  [ -z "$owner_email" ] || set_env YATO_OWNER_EMAIL "$owner_email"
}

save_owner() { # as soon as it changes after Enter
  open_settings
  set_owner
  save_settings
}

opens_port() { # with these answers, others than this server reach YATO's own port from now on
  [ "$tls_mode" = proxy ] && ! front_here && [ "$(get_env TRUSTED_PROXIES)" != "$proxy_address" ] &&
    [ "$(get_env WEB_BIND)" != 0.0.0.0 ]
}

front_here() { # the web server in front runs on this server, and is the only one
  ! printf '%s\n' "$proxy_address" | tr ', ' '\n\n' | grep . | grep -qvxE "$loopback"
}
