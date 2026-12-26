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
