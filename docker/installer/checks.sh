# What this server is, what is on it already, and whether YATO can be
# installed. Everything in this part only looks.

field() { sed -n "s/^$1=//p" "$YATO_OS_RELEASE" | head -n 1 | tr -d '"'; }

newer() { # newer <a> <b>: version A is higher than B
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n 1)" = "$1" ]
}

# -------------------------------------------------------- what is there already
docker_installed() { docker --version > /dev/null 2>&1; }
compose_installed() { docker compose version > /dev/null 2>&1; }

to_install() { # what this server lacks, if anything
  if [ "$docker_state" = missing ]; then echo Docker
  elif [ -n "$compose_missing" ]; then echo 'Docker Compose'
  elif ! command -v curl > /dev/null 2>&1; then echo curl # Debian has only wget
  fi
}

own_container() { # own_container <service>: this site's, if it runs. None does while Docker is off.
  $sudo docker ps -q --filter "label=com.docker.compose.project=$project" \
    --filter "label=com.docker.compose.service=$1" 2> /dev/null || true
}

container_name() { # container_name <service>: this site's, running or not
  _names=$($sudo docker ps -a --filter "label=com.docker.compose.project=$project" \
    --filter "label=com.docker.compose.service=$1" --format '{{.Names}}' 2> /dev/null | head -n 1)
  printf '%s' "${_names:-$project-$1-1}"
}

# The images are the part that takes long to download. The database and the
# rest came with them.
images_here() {
  [ "$docker_state" = running ] &&
    $sudo docker image inspect "$registry/api:$version" "$registry/web:$version" "$registry/judge:$version" \
      > /dev/null 2>&1
}

# YATO is installed when its database is there. A settings file alone is an
# install that was stopped halfway.
look_for_site() {
  docker_state=missing compose_missing= site_state=new site_version= files_version= pinned= site_runs=
  if [ -n "$no_sudo" ]; then return 0; fi
  open_settings
  if docker_installed; then
    docker_state=running
    $sudo docker info > /dev/null 2>&1 || docker_state=stopped
    compose_installed || compose_missing=1
  fi
  if database_exists; then
    site_state=installed
    site_runs=$(own_container api)
    find_version
  elif $sudo test -f "$env_file"; then
    site_state=unfinished
  fi
}

database_exists() {
  _volume=${project}_postgres
  if [ "$docker_state" = running ]; then
    $sudo docker volume ls --format '{{.Name}}' | grep -qxF "$_volume"
  else
    # Docker can't be asked, but its folder tells.
    $sudo test -d "$(docker_folder)/volumes/$_volume"
  fi
}

# Whether anybody has registered: yes, no, or unknown while the database is off.
# The first account owns the site.
look_for_accounts() {
  accounts=no first_account=
  [ "$site_state" = installed ] || return 0
  accounts=unknown
  _database=$(own_container postgres)
  [ -n "$_database" ] || return 0
  first_account=$($sudo docker exec "$_database" psql -U yato -tAc \
    'select username from users order by id limit 1' 2> /dev/null) || return 0
  if [ -n "$first_account" ]; then accounts=yes; else accounts=no; fi
}

own_time_zone() { # the server's; empty on UTC, where the clock of a rented server is
  _zone=$(readlink "$YATO_LOCALTIME" 2> /dev/null || true)
  _zone=${_zone##*zoneinfo/}
  case $_zone in ''|/*|Etc/*|UTC|UCT|GMT*|Universal|Zulu|Greenwich) return 0 ;; esac
  if check_time_zone "$_zone"; then printf '%s' "$_zone"; fi
}

docker_folder() {
  _folder=$($sudo sed -n 's/.*"data-root" *: *"\([^"]*\)".*/\1/p' "$YATO_DOCKER_CONFIG" 2> /dev/null || true)
  printf '%s' "${_folder:-$YATO_DOCKER_DIR}"
}

# The version whose API has a container. An upgrade that was stopped halfway has
# replaced the files already. Without a container, the one held by hand in the
# settings, or the one the files are for.
find_version() {
  pinned=$(get_env YATO_TAG)
  files_version=$($sudo cat "$install_dir/yato/compose.prod.yaml" 2> /dev/null | version_in_compose)
  site_version=
  if [ "$docker_state" = running ]; then
    site_version=$($sudo docker ps -a --filter "label=com.docker.compose.project=$project" \
      --filter label=com.docker.compose.service=api --format '{{.Image}}' | sed -n "s|^$registry/api:||p" | head -n 1)
  fi
  site_version=${site_version:-${pinned:-$files_version}}
  case $site_version in *[!0-9.]*) site_version= ;; esac
}

version_in_compose() { sed -n 's/.*{YATO_TAG:-\([0-9.]*\)}.*/\1/p' | head -n 1; }

# ---------------------------------------------------------- "Checking this server"
trouble() { # trouble <text>: a problem that stops the install, after the rest is listed
  if [ -n "$heading" ]; then
    say ''
    say "$heading"
    heading=
  fi
  mark bad "$1"
  troubles=1
}

# Every problem is listed before it stops, so one visit to the server is enough
# to fix them all.
check_server() {
  troubles=
  say 'Checking this server'
  check_system
  if [ -n "$no_sudo" ]; then
    trouble 'Installing needs administrator rights, and this server has no sudo. Become root with `su -`, then run the same command again.'
  else
    check_version
    check_ports
  fi
  check_downloads
  if [ -z "$no_sudo" ]; then
    check_docker
    check_settings
  fi
  [ -n "$troubles" ] || return 0
  say 'Nothing has changed on this server.'
  give_up
}

# A newer version may have changed the database in a way this one can't read,
# also when somebody has gone back by hand since.
check_version() {
  for _theirs in $site_version $files_version; do
    newer "$_theirs" "$version" || continue
    trouble "This installer is for $version, but this site runs $_theirs. An older version can't read a newer one's database. Run the newest installer instead."
    return 0
  done
}

check_system() {
  [ -r "$YATO_OS_RELEASE" ] ||
    die "This isn't a Linux server. YATO runs on Ubuntu 22.04, 24.04 and 26.04, and on Debian 12 and 13."
  os_id=$(field ID)
  version_id=$(field VERSION_ID)
  codename=$(field VERSION_CODENAME)
  case $os_id in
    ubuntu) _name=Ubuntu ;;
    debian) _name=Debian ;;
    *) _name=$(field NAME) ;;
  esac
  _facts="$_name $version_id, $(count "$(nproc)" CPU)"
  _warning= _problem=

  # In GiB, rounded: a server sold with 2 GB reports a little less.
  _memory=$(awk '/^MemTotal:/ { print $2 }' "$YATO_MEMINFO")
  if [ "$_memory" -lt 1677721 ]; then
    _warning="This server has $(gigabytes "$_memory") of memory. YATO needs 2 GB, so judging may fail."
  else
    _facts="$_facts, $(((_memory + 524288) / 1048576)) GB of memory"
  fi

  _free=$(free_space)
  case $site_state in installed) disk_needs=4 ;; *) disk_needs=6 ;; esac
  disk_free=$((_free / 976563)) # in GB
  if images_here || [ "$_free" -ge $((disk_needs * 976563)) ]; then
    _facts="$_facts, $(gigabytes "$_free") free"
  elif [ "$site_state" = unfinished ]; then
    # Most of it may be here already.
    _warning="${_warning:+$_warning }Only $(gigabytes "$_free") of disk space is free. That may not be enough to finish."
  else
    _problem="Only $(gigabytes "$_free") of disk space is free. YATO needs $disk_needs GB."
  fi

  case "$os_id $version_id" in
    'ubuntu 22.04'|'ubuntu 24.04'|'ubuntu 26.04'|'debian 12'|'debian 13') mark ok "$_facts" ;;
    *) trouble "$_name $version_id isn't supported. YATO runs on Ubuntu 22.04, 24.04 and 26.04, and on Debian 12 and 13." ;;
  esac
  _processor=$(uname -m)
  [ "$_processor" = x86_64 ] ||
    trouble "This server's processor is $_processor. YATO needs a 64-bit Intel or AMD one."
  [ -z "$_problem" ] || trouble "$_problem"
  [ -z "$_warning" ] || mark warn "$_warning"
  if systemd-detect-virt --quiet --container 2> /dev/null; then
    mark warn 'This server is itself a container, where the judge may not start. A virtual machine works.'
  fi
}

count() { if [ "$1" = 1 ]; then printf '1 %s' "$2"; else printf '%s %ss' "$1" "$2"; fi; }

gigabytes() { # gigabytes <kB>: "42 GB", and "1.5 GB" when it matters
  awk -v kb="$1" 'BEGIN {
    n = kb * 1024 / 1e9
    s = (n < 10) ? sprintf("%.1f", n) : sprintf("%d", n)
    sub(/\.0$/, "", s)
    print s " GB"
  }'
}

free_space() { # in kB, where Docker keeps the images
  _folder=/var/lib/containerd # what a new Docker uses
  if [ "$docker_state" != missing ]; then
    _folder=$(docker_folder)
    _info=$($sudo docker info --format '{{.DockerRootDir}} {{.DriverStatus}}' 2> /dev/null || true)
    [ -z "$_info" ] || _folder=${_info%% *}
    case $_info in *io.containerd.*) _folder=/var/lib/containerd ;; esac
  fi
  while [ ! -d "$_folder" ]; do _folder=$(dirname "$_folder"); done
  df -Pk "$_folder" | awk 'NR == 2 { print $4 }'
}

# Ports 80 and 443, unless they are YATO's already or another web server is
# meant to stand in front.
check_ports() {
  port_holder= other_holder= port_names=
  [ "${f_tls:-$(get_env YATO_TLS)}" = proxy ] || look_at_ports
}

look_at_ports() {
  port_holder= other_holder= port_names=
  [ -z "$(own_container caddy)" ] || return 0
  _http=$(port_user 80)
  _https=$(port_user 443)
  if [ -z "$_http$_https" ]; then
    mark ok 'Ports 80 and 443 are free'
  elif [ "$_http" = "$_https" ]; then
    port_in_use "$_http" 'ports 80 and 443'
  else
    [ -z "$_http" ] || port_in_use "$_http" 'port 80'
    [ -z "$_https" ] || port_in_use "$_https" 'port 443'
  fi
}

# Leaves the last one in $port_holder: visitors reach that one, so YATO could go
# behind it. A different one on port 80 is in $other_holder then.
port_in_use() { # port_in_use <by whom> <ports>
  _in_docker=
  case $1 in \"*) _in_docker=', which runs in Docker,' ;; esac
  mark warn "$1$_in_docker is using $2, which YATO needs."
  other_holder=$port_holder port_holder=$1 port_names=$2
  case $1 in Another*) port_holder="the program on $2" ;; esac
}

port_user() { # port_user <port>: who has it, with quotes when it runs in Docker
  # Browsers use 443 over UDP too, for HTTP/3, and Caddy ends when it can't have both.
  if [ "$1" = 443 ]; then _udp=u; else _udp=; fi
  _app=$($sudo docker ps --filter "publish=$1" ${_udp:+--filter publish=443/udp} --format '{{.Names}}' 2> /dev/null | head -n 1)
  if [ -n "$_app" ]; then printf '"%s"' "$_app"; return 0; fi
  _row=$($sudo ss -H "-ltnp$_udp" "sport = :$1" 2> /dev/null | head -n 1)
  [ -n "$_row" ] || return 0
  _program=$(printf '%s' "$_row" | sed -n 's/.*users:(("\([^"]*\)".*/\1/p')
  printf '%s' "${_program:-Another program}"
}

# The release itself, 56 kB of files, is downloaded here already.
check_downloads() {
  bundle_file=$work/bundle.tar.gz
  _hosts= _asked=
  if ! images_here; then
    _hosts='ghcr.io registry-1.docker.io'
    [ "$docker_state" != missing ] || _hosts="$_hosts download.docker.com"
  fi
  # All at once: a server that doesn't answer takes eight seconds to say so.
  for _host in $_hosts; do
    ( answers "https://$_host/v2/" || : > "$work/silent-$_host" ) &
    _asked="$_asked $!"
  done
  if [ -z "$bundle" ]; then
    _host=${YATO_RELEASES#*://}
    _host=${_host%%/*}
    _hosts="$_hosts $_host"
    ( fetch 20 "$YATO_RELEASES/v$version/yato-v$version.tar.gz" > "$bundle_file" 2> /dev/null ||
        [ $? = 2 ] || : > "$work/silent-$_host" ) &
    _asked="$_asked $!"
  fi
  if [ -n "$_asked" ]; then
    waiting 'Asking the download servers'
    # shellcheck disable=SC2086 # one word per process
    wait $_asked
    waited
  fi
  set --
  for _host in $_hosts; do
    [ -e "$work/silent-$_host" ] || continue
    case $_host in registry-1.docker.io) _host='Docker Hub' ;; esac
    set -- "$@" "$_host"
  done
  case $# in
    0) [ -z "$_hosts" ] || mark ok 'The download servers answer'; check_bundle; return 0 ;;
    1) _doesnt="doesn't" _it=it ;;
    *) _doesnt="don't" _it=them ;;
  esac
  trouble "$(printf '%s\n' "$@" | in_words) $_doesnt answer, and the installer downloads from there. Run the same command again in a minute. If that doesn't help, check this server's internet connection, or ask whoever runs the network to allow $_it."
}

check_bundle() { # it is a release, and the one this installer is for
  if [ -n "$bundle" ] && ! $sudo cat "$bundle" > "$bundle_file" 2> /dev/null; then
    trouble "There is no file $bundle on this server."
    return 0
  fi
  _holds=$(tar -xzOf "$bundle_file" yato/compose.prod.yaml 2> /dev/null | version_in_compose)
  if [ "$_holds" = "$version" ]; then return 0; fi
  if [ -z "$bundle" ]; then
    trouble "YATO $version can't be downloaded from GitHub at the moment. Try again in a few minutes, with the newest installer:"
    say "    $(installer_line)"
  elif [ -z "$_holds" ]; then
    trouble "$bundle isn't a YATO release. Its name looks like yato-v$version.tar.gz."
  else
    trouble "$bundle holds YATO $_holds, but this installer is for $version. Use the installer that belongs to it."
  fi
}

check_docker() {
  case $docker_state in
    missing) mark note 'Docker is missing, so the installer will add it'; return 0 ;;
    stopped) mark note "Docker isn't running, so the installer will start it" ;;
  esac
  case $(command -v docker) in */snap/bin/*)
    trouble "This Docker came from the snap store, which can't read YATO's files. If nothing else uses it, remove it with \`${as_root}snap remove docker\`, then run the same command again."
    return 0 ;;
  esac
  [ -n "$compose_missing" ] || return 0
  if [ "$os_id $version_id" = 'debian 12' ] && package_installed docker.io; then
    trouble "The Docker that comes with Debian 12 is too old for YATO. Remove it with \`${as_root}apt-get remove docker.io\`, then run the same command again. The installer then adds a newer one."
  else
    mark note 'Docker Compose is missing, so the installer will add it'
  fi
}

package_installed() { dpkg-query -W -f '${Status}' "$1" 2> /dev/null | grep -q '^install ok installed'; }

# A database only opens with the passwords in its settings file.
check_settings() {
  [ "$site_state" = installed ] || return 0
  if $sudo test -f "$env_file"; then return 0; fi
  _there=$($sudo docker ps -a --filter "label=com.docker.compose.project=$project" \
    --format '{{.Label "com.docker.compose.project.working_dir"}}' 2> /dev/null | head -n 1)
  if [ -z "$_there" ] || ! $sudo test -f "$_there/.env.production"; then
    trouble "YATO's database is here, but its settings file is missing. Put the copy from your backup at $env_file, then run the same command again."
  elif [ "${_there##*/}" = yato ]; then
    trouble "YATO is installed in ${_there%/yato}, not in $install_dir. Run this instead:"
    say "    $(installer_line "${_there%/yato}")"
  else
    trouble "YATO was started from $_there. To let the installer look after it, copy $_there/.env.production to $env_file, then run the same command again."
  fi
}
