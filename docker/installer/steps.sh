# What happens after Enter, step by step. Every step can be stopped: running
# the same command again goes on from there.

install_site() {
  open_log
  stage=installing
  mkdir "$work/new"
  tar -xzf "$bundle_file" -C "$work/new"
  if [ "$site_state" = installed ]; then
    # The site keeps running with its old files until the new version is here. Only
    # what was typed about its first account is written down before that.
    if [ -n "$interactive" ] && [ "$accounts" = no ]; then
      step 'Preparing this server' 'This server could not be prepared'
      run save_owner
    fi
    get_docker
    download
    prepare_server
  else
    # The answers first, so they survive whatever goes wrong after them.
    prepare_server
    get_docker
    download
  fi
  start_site
}

compose() { # compose <arguments…>: for the site that is in place
  $sudo docker compose -f "$install_dir/yato/compose.prod.yaml" --env-file "$env_file" "$@"
}

# --------------------------------------------------------------- files and settings
prepare_server() { # takes no time, so it gets no line of its own when it is done
  step 'Preparing this server' 'This server could not be prepared'
  run change_server
}

change_server() {
  $sudo mkdir -p "$install_dir/yato"
  # Into the folder itself: it may be a link to another disk, which tar would replace.
  $sudo tar -xzf "$bundle_file" -C "$install_dir/yato" --strip-components 1
  link_command
  ( cd "$install_dir/yato" && $sudo sh docker/prod.sh --env-only --no-database )
  open_settings
  pick_ports
  save_answers
  save_settings
  write_caddyfile
  write_units
  lift_restriction
  open_firewall
}

link_command() { # `yato`, unless another program has that name
  case $(readlink "$YATO_BIN/yato" 2> /dev/null) in
    */yato/docker/yato.sh) ;; # YATO's own, also from another folder
    *) if [ -e "$YATO_BIN/yato" ] || [ -L "$YATO_BIN/yato" ]; then return 0; fi ;;
  esac
  $sudo mkdir -p "$YATO_BIN"
  $sudo ln -sfn "$install_dir/yato/docker/yato.sh" "$YATO_BIN/yato"
}

# Other programs like 3000 and 3001 too. A site in use keeps its ports,
# because another web server may lead there.
pick_ports() {
  [ "$accounts" = no ] || return 0
  _web=$(get_env WEB_PORT)
  _api=$(get_env API_PORT)
  _web=${_web:-3000} _api=${_api:-3001}
  _was=$_web/$_api
  while ! port_free "$_web"; do
    _web=$((_web + 1))
    [ "$_web" != "$_api" ] || _web=$((_web + 1))
  done
  while [ "$_api" = "$_web" ] || ! port_free "$_api"; do _api=$((_api + 1)); done
  if [ "$_web/$_api" = "$_was" ]; then return 0; fi
  set_env WEB_PORT "$_web"
  set_env API_PORT "$_api"
}

port_free() { # port_free <port>: nobody has it, or YATO itself
  case $(port_user "$1") in ''|"\"$project-"*) ;; *) return 1 ;; esac
}

# Ubuntu keeps programs from making a sandbox of their own, which is what the
# judge does with every submission.
sandbox_restricted() {
  case "$os_id $version_id" in 'ubuntu 24.04'|'ubuntu 26.04') ;; *) return 1 ;; esac
  # The file alone does nothing until the server starts again.
  [ ! -e "$YATO_SYSCTL_DIR/99-yato.conf" ] ||
    [ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2> /dev/null)" = 1 ]
}

lift_restriction() {
  sandbox_restricted || return 0
  printf 'kernel.apparmor_restrict_unprivileged_userns = 0\n' |
    $sudo tee "$YATO_SYSCTL_DIR/99-yato.conf" > /dev/null
  # Inside a container only its host can. The judge tells if it can't work.
  $sudo sysctl -p "$YATO_SYSCTL_DIR/99-yato.conf" || echo 'Going on without that setting.'
}

firewall_closed() { # it is on, and doesn't let visitors in yet
  [ "$tls_mode" != proxy ] || return 1
  _rules=$($sudo ufw status 2> /dev/null) || return 1
  case $_rules in *'Status: active'*) ;; *) return 1 ;; esac
  for _port in 80 443; do
    printf '%s\n' "$_rules" | grep -qE "^$_port(/tcp)? +ALLOW +Anywhere" || return 0
  done
  return 1
}

open_firewall() {
  firewall_closed || return 0
  $sudo ufw allow 80/tcp
  $sudo ufw allow 443/tcp
}

# ------------------------------------------------------------------------- Docker
get_docker() {
  _lacks=$(to_install)
  if [ -n "$_lacks" ]; then
    step "Installing $_lacks" "$_lacks was not installed"
    run install_packages
    step_done "$_lacks installed"
  elif [ "$docker_state" = stopped ]; then
    step 'Starting Docker' 'Docker did not start'
    run start_docker
    step_done 'Docker started'
  fi
  docker_state=running compose_missing=
}

install_packages() {
  [ "$docker_state" != missing ] || add_docker_source
  # Another program's broken package source is no reason to stop.
  apt_get update || echo 'Going on with the package lists that are here.'
  set -- curl
  if [ "$docker_state" = missing ]; then
    set -- "$@" docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  elif [ -n "$compose_missing" ]; then
    # Docker's own, Ubuntu's or Debian's.
    for _package in docker-compose-plugin docker-compose-v2 docker-compose; do
      if apt-cache show "$_package" > /dev/null 2>&1; then set -- "$@" "$_package"; break; fi
    done
  fi
  apt_get install -y "$@"
  start_docker
}

add_docker_source() { # unless it is there: a second one with another key is an error
  if $sudo grep -rqsE '^(deb|URIs:).*download\.docker\.com' "$YATO_APT_DIR/sources.list" "$YATO_APT_DIR/sources.list.d"; then
    return 0
  fi
  _keyring=$YATO_APT_DIR/keyrings/docker.asc
  fetch 60 "https://download.docker.com/linux/$os_id/gpg" > "$work/docker.asc"
  $sudo mkdir -p "$YATO_APT_DIR/keyrings" "$YATO_APT_DIR/sources.list.d"
  $sudo install -m 0644 "$work/docker.asc" "$_keyring"
  printf 'deb [arch=amd64 signed-by=%s] https://download.docker.com/linux/%s %s stable\n' \
    "$_keyring" "$os_id" "$codename" | $sudo tee "$YATO_APT_DIR/sources.list.d/docker.list" > /dev/null
}

# Servers install their own updates right after they first start, and only one
# program can install at a time. An installation that was cut off is finished first.
apt_get() { # in a step: what it says goes straight to the log, and is read from there
  _left=120 _waited=
  until
    _said_from=$(($(wc -l < "$YATO_LOG") + 1))
    $sudo env DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 LC_ALL=C.UTF-8 \
      sh -c 'dpkg --configure -a && exec apt-get "$@"' apt-get "$@"
  do
    tail -n "+$_said_from" "$YATO_LOG" | grep -qE 'Could not get lock|frontend lock' && [ "$_left" -gt 0 ] || return 1
    _left=$((_left - 1))
    [ -n "$_waited" ] || now_doing "Waiting for the system's own updates"
    _waited=1
    sleep 5
  done
  [ -z "$_waited" ] || now_doing "$step_name"
}

start_docker() {
  $sudo docker info > /dev/null 2>&1 && return 0
  if $sudo systemctl enable --now docker; then
    for _second in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
      $sudo docker info > /dev/null 2>&1 && return 0
      sleep 1
    done
  fi
  echo '--- What Docker says:'
  $sudo journalctl -u docker -n 8 -o cat --no-pager
  return 1
}

# ----------------------------------------------------------------------- download
download() {
  if [ "$doing" != upgrade ] && images_here; then return 0; fi
  step 'Downloading YATO' 'YATO was not downloaded'
  run pull_images
  step_done 'YATO downloaded'
}

pull_images() {
  if docker compose --help 2> /dev/null | grep -q json; then
    { new_images --progress json pull --policy missing 2>&1 && : > "$work/pulled"; } | show_progress
    [ -e "$work/pulled" ]
  else
    new_images pull --quiet --policy missing
  fi
  # The database, the queue and Caddy have updates of their own. The ones that
  # are here work too.
  if [ "$doing" = upgrade ]; then
    if [ "$tls_mode" = proxy ]; then set --; else set -- caddy; fi
    new_images --progress quiet pull postgres rabbitmq "$@" || echo 'Going on with the images that are here.'
  fi
}

new_images() { # new_images <compose arguments…>: with the new version's files, before they are in place
  _file=$work/new/yato/compose.prod.yaml
  if [ "$tls_mode" != proxy ]; then set -- --profile caddy "$@"; fi
  # Downloading needs none of the settings, but Compose insists on those the
  # file calls required, and an older site can lack one.
  # shellcheck disable=SC2046 # one word per setting
  $sudo env YATO_TAG="$version" $(sed -n 's/.*{\([A-Z_]*\):?.*/\1=x/p' "$_file" | sort -u) \
    docker compose -f "$_file" --env-file "$work/settings" "$@"
}

# Reads what Compose reports, a JSON object on each line. How much has arrived
# goes on the step's line, and the rest, in plain text, to the log.
show_progress() {
  if [ "$doing" = upgrade ]; then _of='up to'; else _of=about; fi
  awk -v file="$work/detail" -v size="$_of $download_size" '
    function string(key,   from, c, out) {
      from = index($0, "\"" key "\":\"")
      if (!from) return ""
      from += length(key) + 4
      while ((c = substr($0, from++, 1)) != "" && c != "\"") {
        if (c == "\\") { c = substr($0, from++, 1); if (c == "n") c = "\n" }
        out = out c
      }
      return out
    }
    function number(key) {
      return match($0, "\"" key "\":[0-9]+") ? substr($0, RSTART + length(key) + 3, RLENGTH - length(key) - 3) + 0 : 0
    }
    /"parent_id":/ { # a layer
      id = string("id")
      state = string("text")
      before = here[id]
      if (state == "Downloading") { here[id] = number("current"); total[id] = number("total") }
      else if (state == "Download complete" || state == "Pull complete") here[id] = total[id]
      sum += here[id] - before
      if (sum > 0 && sum != shown) {
        printf (sum < 1e9 ? "%.0f MB of %s" : "%.1f GB of %s"), sum / (sum < 1e9 ? 1e6 : 1e9), size > file
        close(file)
        shown = sum
      }
      next
    }
    /"status":"Working"/ { next }
    /"message":/ { print string("message"); next }
    /"id":/ { print string("id") ": " string("text") (string("details") == "" ? "" : ", " string("details")); next }
    { print }'
}

# -------------------------------------------------------------------------- start
start_site() {
  step 'Starting the site' 'The site did not start'
  asked_at=$step_start # Caddy asks for a certificate as soon as it runs
  if [ "$accounts" != yes ]; then
    # What an account needs, and nothing yet that others can reach.
    _known=$accounts
    run start_containers api
    look_for_accounts
    # A site that runs without accounts is open to everybody until now.
    if [ "$_known/$accounts" = no/yes ] && owner_known; then overtaken=1; fi
    make_owner
    step_trouble='The site did not start'
    if [ "$accounts" = yes ]; then run save_owner; fi # which forgets them now
  fi
  run start_everything
  step_done "Site started${owner_made:+, owner account made}"
}

# With the answers from before Enter. While the database was off, the installer
# couldn't tell whether the site has accounts, so it asks here. With nobody to
# ask, it says what is missing before the site opens.
make_owner() {
  [ "$accounts" = no ] || return 0
  step_trouble='The owner account was not made'
  if ! owner_known; then
    if [ -z "$interactive" ]; then
      if owner_incomplete; then step_failed "$why Run the same command again with what is missing."; fi
      return 0
    fi
    stop_ticking
    find_owner
    step 'Starting the site' "$step_trouble"
  fi
  while :; do
    run register_owner
    look_for_accounts
    case $accounts/$(cat "$work/owner") in
      */owner) owner_made=1; break ;;
      */member | yes/*) overtaken=1; break ;; # somebody has registered since, maybe with the same name
      */'refused username') refused_answer owner_username username "username $owner_username" --owner-username ;;
      */'refused email') refused_answer owner_email 'e-mail address' "e-mail address $owner_email" --owner-email ;;
      */'refused password') refused_answer owner_password password 'password in YATO_OWNER_PASSWORD' password ;;
    esac
    ask_missing
    step 'Starting the site' "$step_trouble"
  done
  accounts=yes
}

# Goes on if someone can type another one. No later run tries the refused one again.
refused_answer() { # refused_answer <variable> <what> <what, with its value> <what to change>
  eval "$1="
  run save_owner
  [ -n "$interactive" ] || step_failed "The site doesn't accept the $3. Run the same command again with another $4."
  stop_ticking
  say ''
  mark bad "The site doesn't accept this $2. Type another one."
}

register_owner() { # what the site answers goes to a file; the password only through the pipe
  printf '%s\n' "$owner_username" "$owner_email" "$owner_password" |
    compose exec -T api /nodejs/bin/node -e "$(owner_script)" > "$work/owner"
  cat "$work/owner"
  case $(cat "$work/owner") in owner|member|'refused username'|'refused email'|'refused password') ;; *) return 1 ;; esac
}

# Runs in the API's container, as its own health check does: makes the account,
# then ends the session that comes with it. In there the port is always 3001;
# API_PORT is where this server publishes it.
owner_script() {
  cat <<'JS'
const [username, email, password] = require('fs').readFileSync(0, 'utf8').split('\n');
const call = (path, body, token) =>
  fetch(`http://127.0.0.1:3001${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
(async () => {
  const response = await call('/auth/register', { username, email, password });
  const answer = await response.json();
  if (response.ok) {
    await call('/auth/logout', {}, answer.token);
    console.log(answer.user.level === 100 ? 'owner' : 'member');
    return;
  }
  const taken = /username|email/.exec(answer.data?.key);
  const field = answer.data?.issues?.[0]?.path?.[0] ?? taken?.[0];
  console.log(field ? `refused ${field}` : `failed ${response.status} ${answer.message}`);
})();
JS
}

start_containers() { # start_containers [<service>]: with everything that one needs, or all of them
  ( cd "$install_dir/yato" && $sudo sh docker/prod.sh "$@" ) && return 0
  ask_containers
  return 1
}

start_everything() {
  [ "$tls_mode" != proxy ] || remove_caddy
  _caddy=$(own_container caddy)
  start_containers
  [ -z "$_caddy" ] || reload_caddy
}

# Turning a profile off does not stop the container it started.
remove_caddy() { compose --profile caddy rm -sf caddy || true; }

# Compose replaces a container only when its own settings change, so a Caddy
# that was already running still has the old Caddyfile and certificate files.
reload_caddy() {
  compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --force && return 0
  echo 'Caddy refused the new settings.'
  return 1
}

ask_containers() { # what those that don't run say, for the log
  $sudo docker ps -a --filter "label=com.docker.compose.project=$project" --format '{{.Names}} {{.Status}}' |
    grep -E ' (Exited|Restarting|Created|Dead)|unhealthy' | while read -r _name _status; do
      echo "--- $_name: $_status"
      $sudo docker logs --tail 20 "$_name" 2>&1
    done
}

# ------------------------------------------------------------- why a step failed
known_cause() { # known_cause <what the programs said>: in plain words in $why, and a page in $page
  page=
  case $1 in
    *toomanyrequests*|*'pull rate limit'*)
      why='Docker Hub limits downloads per network, and this network has used them up. Run the same command again in a few hours.'
      return 0 ;;
    *[Nn]'o space left on device'*|*"don't have enough free space"*)
      _missing=$((disk_needs - disk_free))
      [ "$_missing" -ge 2 ] || _missing=2
      why="The disk is full. Free $_missing GB, then run the same command again."
      return 0 ;;
    *'address already in use'*|*'port is already allocated'*)
      _port=$(printf '%s\n' "$1" | sed -n -e 's/.*host port for [0-9.]*:\([0-9]*\):.*/\1/p' -e t \
        -e 's/.*:\([0-9][0-9]*\)\(\/tcp\)\{0,1\}[: ].*\(address already in use\|port is already allocated\).*/\1/p' | head -n 1)
      [ -n "$_port" ] || return 1
      _who=$(port_user "$_port")
      why="${_who:-Another program} is using port $_port, which YATO needs. Turn it off, then run the same command again."
      return 0 ;;
    *'[FATAL]'*) judge_reason "$1"; return 0 ;;
    *'Caddy refused the new settings.'*)
      why="Caddy refused the new settings and keeps serving the old ones. \`${as_root}cat $YATO_LOG\` shows its reason."
      return 0 ;;
  esac
  case $(printf '%s\n' "$1" | tail -n 2) in *'Could not get lock'*|*'frontend lock'*)
    why='The system has been installing its own updates for ten minutes. Run the same command again when it is done.'
    return 0 ;;
  esac
  case $step_name in Installing*|Downloading*) ;; *) return 1 ;; esac
  _silent=$(printf '%s\n' "$1" | grep -iE -e 'no such host|no route to host|unreachable|temporary failure' \
    -e 'time[d -]*out|deadline exceeded|connection (refused|reset)|unexpected EOF' \
    -e 'could not (resolve|connect)|unable to connect|did not answer') || return 1
  _host=$(printf '%s\n' "$_silent" | sed -n 's|.*https\{0,1\}://\([^/":]*\).*|\1|p' | tail -n 1)
  case $_host in
    '') _host='A download server' ;;
    *.docker.io|*cloudflare.docker.com) _host='Docker Hub' ;;
  esac
  why="$_host did not answer. Check this server's internet connection, then run the same command again. It continues where it stopped."
}

judge_reason() { # judge_reason <its log>: why it stopped, in $why
  why=$(printf '%s\n' "$1" | sed -n 's/.*\[FATAL\] //p' | tail -n 1)
  [ -n "$why" ] || return 1
  why="The judge did not start: $why"
  page='diving-deeper/operating.md#the-judge-does-not-start'
}
