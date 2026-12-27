#!/bin/sh
# "Checking this server": what it finds, what it says, and that it only looks.
set -eu
. "$(dirname "$0")/harness.sh"

# look [<flag>…]: the checks alone, and what they found out.
look() {
  part look <<'PART'
start_up
parse_flags "$@"
become_admin
look_for_site
check_server
echo "site=$site_state/$site_version docker=$docker_state compose=${compose_missing:+missing} port=$port_holder/$other_holder"
PART
  if run_with "$c" /nonexistent sh "$c/look.sh" --dir "$c/opt" "$@" \
    > "$c/said" 2>&1; then looked=0; else looked=1; fi
  cat "$c/said"
  return "$looked"
}
found() { says "$c/said" "$@"; } # what the last look printed

# ------------------------------------------------------------------------- the server
fine() {
  new_case fine
  look && cat > "$c/want" <<'WANT' && diff "$c/want" "$c/said"
Checking this server
  ✓ Ubuntu 24.04, 4 CPUs, 8 GB of memory, 42 GB free
  ✓ Ports 80 and 443 are free
  ✓ The download servers answer
site=new/ docker=running compose= port=/
WANT
}
systems() {
  for spec in "ubuntu 22.04 jammy Ubuntu" "ubuntu 24.04 noble Ubuntu" "ubuntu 26.04 resolute Ubuntu" \
              "debian 12 bookworm Debian" "debian 13 trixie Debian"; do
    # shellcheck disable=SC2086
    set -- $spec
    new_case "os-$1-$2"
    os_release "$c" "$1" "$2" "$3"
    look && found "✓ $4 $2, 4 CPUs" || return 1
  done
}
fedora() { new_case fedora; os_release "$c" fedora 41 ''; echo 'NAME="Fedora Linux"' >> "$c/os-release"; look; }
old_ubuntu() { new_case old-ubuntu; os_release "$c" ubuntu 20.04 focal; look; }
arm() { new_case arm; echo aarch64 > "$c/arch"; look; }
not_linux() { # whose readlink knows less, as on a Mac
  new_case not-linux
  rm "${c:?}/os-release"
  looks_in=$(without readlink)
  printf '#!/bin/sh\necho "readlink: illegal option -- m" >&2; exit 1\n' > "$tmp/few/readlink/fake/readlink"
  chmod +x "$tmp/few/readlink/fake/readlink"
  look --dir ../opt
}
no_sudo() { new_case no-sudo; looks_in=$(without sudo); look; }
small_disk() { new_case small-disk; echo 1464844 > "$c/free"; look; }
small_memory() {
  new_case small-memory
  echo 'MemTotal:         982344 kB' > "$c/meminfo"
  look && found '! This server has 1 GB of memory. YATO needs 2 GB, so judging may fail.' '✓ Ubuntu 24.04, 4 CPUs, 42 GB free'
}
two_gigabytes() { # such a server reports a little less, because the kernel keeps some
  new_case two-gigabytes
  echo 'MemTotal:        1964412 kB' > "$c/meminfo"
  look && found '2 GB of memory' && ! grep -q 'judging may fail' "$c/said"
}
lxc() {
  new_case lxc
  echo lxc > "$c/virt"
  look && found '! This server is itself a container, where the judge may not start. A virtual machine works.'
}

ok "server: all fine, says so in four lines" fine
ok "server: Ubuntu 22.04, 24.04, 26.04 and Debian 12, 13, are fine" systems
refused_with "server: Fedora, says which systems work" fedora "✗ Fedora Linux 41 isn't supported." \
  "Ubuntu 22.04, 24.04 and 26.04, and on Debian 12 and 13" "Nothing has changed on this server."
refused "server: Ubuntu 20.04, says which systems work" "Ubuntu 20.04 isn't supported." old_ubuntu
refused "server: an ARM processor, says which ones work" "YATO needs a 64-bit Intel or AMD one" arm
refused "server: not Linux at all, says so" "This isn't a Linux server" not_linux
refused "server: no sudo and not root, says how to become root" \
  'this server has no sudo. Become root with `su -`, then run the same command again.' no_sudo
refused "server: 1.5 GB of disk free, says how much it needs" \
  "Only 1.5 GB of disk space is free. YATO needs 6 GB." small_disk
ok "server: 1 GB of memory, warns and goes on" small_memory
ok "server: 2 GB of memory, is enough" two_gigabytes
ok "server: itself a container, warns and goes on" lxc

# ------------------------------------------------------------------------------ ports
nginx_on_80() {
  new_case nginx
  echo '80 nginx' > "$c/ports"
  look && found '! nginx is using port 80, which YATO needs.' 'port=nginx/'
}
nginx_on_both() {
  new_case nginx-both
  printf '80 nginx\n443 nginx\n' > "$c/ports"
  look && found '! nginx is using ports 80 and 443, which YATO needs.'
}
other_docker_app() {
  new_case docker-app
  printf '80 docker-proxy\n' > "$c/ports"
  echo '80 wiki' > "$c/others"
  look && found '! "wiki", which runs in Docker, is using port 80, which YATO needs.' 'port="wiki"/'
}
two_servers() { # HTTPS visitors reach the one on 443
  new_case two-servers
  printf '80 nginx\n443 apache2\n' > "$c/ports"
  look && found '! nginx is using port 80, which YATO needs. ! apache2 is using port 443, which YATO needs.' \
    'port=apache2/nginx'
}
unnamed_server() { # one in another namespace, for example
  new_case unnamed-server
  printf '80\n443 apache2\n' > "$c/ports"
  look && found '! Another program is using port 80, which YATO needs.' 'port=apache2/the program on port 80'
}
vpn_on_udp() { # Caddy ends when it can't have that port too, for HTTP/3
  new_case vpn-on-udp
  echo '443/udp openvpn' > "$c/ports"
  look && found '! openvpn is using port 443, which YATO needs.' || return 1
  echo '443/udp wg-easy' > "$c/others"
  echo '443/udp docker-proxy' > "$c/ports"
  look && found '! "wg-easy", which runs in Docker, is using port 443, which YATO needs.'
}
other_udp() { # browsers only use it on 443
  new_case other-udp
  printf '80/udp game\n3000/udp game\n' > "$c/ports"
  printf '80/udp app\n3000/udp app\n' > "$c/others"
  look && found '✓ Ports 80 and 443 are free' && is_free 3000
}
is_free() { # is_free <port>: for the installer, in the same case
  { echo ". $tmp/lib.sh"; echo 'port_free "$1"'; } > "$c/port.sh"
  run_with "$c" /nonexistent sh "$c/port.sh" "$1"
}
own_ports() {
  new_case own-ports
  installed_site 1.2.0
  printf '80 caddy\n443 caddy\n' > "$c/ports"
  echo 'caddy 443 x' > "$c/containers"
  look && ! grep -q 'which YATO needs' "$c/said" && found 'port=/'
}
behind_already() { # installed behind that nginx, on purpose
  new_case behind
  installed_site 1.2.0 'YATO_TLS="proxy"'
  echo '80 nginx' > "$c/ports"
  look && ! grep -q 'which YATO needs' "$c/said"
}
behind_by_flag() {
  new_case behind-flag
  echo '80 nginx' > "$c/ports"
  look --tls proxy && ! grep -q 'which YATO needs' "$c/said"
}

ok "ports: nginx on 80, names it" nginx_on_80
ok "ports: nginx on both, says so once" nginx_on_both
ok "ports: another app in Docker, names it" other_docker_app
ok "ports: a different program on each, names both" two_servers
ok "ports: a program without a name on one of them, names what it can" unnamed_server
ok "ports: a VPN on 443 over UDP, names it" vpn_on_udp
ok "ports: UDP on any other port, doesn't matter" other_udp
ok "ports: held by YATO itself, are free for it" own_ports
ok "ports: a site behind another web server, has nothing to complain about" behind_already
ok "ports: --tls proxy, has nothing to complain about" behind_by_flag

# -------------------------------------------------------------------------- downloads
silent() { # silent <host…>
  new_case silent
  printf '%s\n' "$@" > "$c/silent"
  look
}
ghcr_silent() { silent ghcr.io; }
asked_once() { [ "$(grep -c '^curl .*releases.test' "$c/calls")" = 1 ] || { grep '^curl' "$c/calls"; return 1; }; }
no_docker_repo() {
  new_case silent-docker
  : > "$c/no-docker"
  echo download.docker.com > "$c/silent"
  look
}
images_here() { # nothing to download: a school may have cut the server off since
  new_case images-here
  installed_site 1.2.3
  for name in api web judge; do echo "ghcr.io/cnrkuo/yato-judge/$name:1.2.3"; done > "$c/images"
  echo ghcr.io > "$c/silent"
  echo 976563 > "$c/free"
  look
}
wget_only() {
  new_case wget-only
  looks_in=$(without curl)
  cat > "$tmp/few/curl/fake/wget" <<'STUB'
#!/bin/sh
echo "wget $*" >> "$CALLS"
case $* in *"$YATO_RELEASES"/v*) cat "$BUNDLE"; exit ;; esac
exit 6 # what it does with the 401 of a registry
STUB
  chmod +x "$tmp/few/curl/fake/wget"
  look && found '✓ The download servers answer' && grep -q '^wget .*https://ghcr.io/v2/' "$c/calls"
}

refused_with "downloads: ghcr.io doesn't answer, names it" ghcr_silent \
  "✗ ghcr.io doesn't answer, and the installer downloads from there. Run the same command again in a minute." \
  "If that doesn't help, check this server's internet connection, or ask whoever runs the network to allow it."
refused "downloads: two don't answer, names both" "ghcr.io and Docker Hub don't answer" \
  silent ghcr.io registry-1.docker.io
refused_and "downloads: the release doesn't come, names that server and asks it once" \
  "releases.test doesn't answer, and the installer downloads from there." asked_once silent releases.test
refused "downloads: Docker's own server doesn't answer, matters when Docker is missing" \
  "download.docker.com doesn't answer" no_docker_repo
ok "downloads: everything is here already, asks nobody and needs no space" images_here
ok "downloads: only wget, works" wget_only

no_such_bundle() { new_case no-such-bundle; run_at "$c" --dir "$c/opt" --yes --access lan --bundle "$c/yato.tar.gz"; }
not_a_release() {
  new_case not-a-release
  echo x > "$c/x"
  tar -czf "$c/yato.tar.gz" -C "$c" x
  run_at "$c" --dir "$c/opt" --yes --access lan --bundle "$c/yato.tar.gz"
}
other_release() {
  new_case other-release
  sh docker/release.sh bundle 1.1.0 "$c/dist" > /dev/null
  run_at "$c" --dir "$c/opt" --yes --access lan --bundle "$c/dist/yato-v1.1.0.tar.gz"
}
no_release() { new_case no-release; : > "$c/no-release"; run_at "$c" --dir "$c/opt" --yes --access lan; }
bundle_of_root() { # who runs the installer may not open it, but root can
  new_case bundle-of-root
  fresh && did "sudo cat $bundle"
}

refused "release: the file isn't there, says so" "There is no file $tmp/cases/no-such-bundle/yato.tar.gz on this server." no_such_bundle
refused "release: another kind of file, says so" "isn't a YATO release." not_a_release
refused "release: a file of another version, says so" "holds YATO 1.1.0, but this installer is for 1.2.3." other_release
ok "release: a file, is read as root" bundle_of_root
refused_with "release: GitHub answers, but doesn't send it, gives the command for a later try" no_release \
  "✗ YATO 1.2.3 can't be downloaded from GitHub at the moment. Try again in a few minutes, with the newest installer:" \
  "curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh -s -- --dir "

# ----------------------------------------------------------------------------- Docker
docker_missing() {
  new_case docker-missing
  : > "$c/no-docker"
  look && found '- Docker is missing, so the installer will add it' 'docker=missing'
}
docker_stopped() {
  new_case docker-stopped
  : > "$c/docker-stopped"
  look && found "- Docker isn't running, so the installer will start it" 'docker=stopped'
}
docker_from_snap() {
  new_case docker-snap
  mkdir -p "$c/snap/bin"
  cp "$fake/docker" "$c/snap/bin/docker"
  looks_in=$c/snap/bin:$fake:/usr/bin
  look
}
compose_missing() {
  new_case compose-missing
  : > "$c/no-compose"
  look && found '- Docker Compose is missing, so the installer will add it' 'compose=missing'
}
compose_too_old() {
  new_case compose-debian-12
  os_release "$c" debian 12 bookworm
  : > "$c/no-compose"
  echo docker.io > "$c/packages"
  look
}

ok "Docker: missing, will be added" docker_missing
ok "Docker: stopped, will be started" docker_stopped
refused_with "Docker: from the snap store, says how to replace it" docker_from_snap \
  "This Docker came from the snap store, which can't read YATO's files." 'sudo snap remove docker'
ok "Docker: without Compose, will be added" compose_missing
refused_with "Docker: Debian 12's own, says how to replace it" compose_too_old \
  "too old for YATO" 'sudo apt-get remove docker.io'

# ----------------------------------------------------------------- what is there already
installed() {
  new_case installed
  installed_site 1.2.0
  look && found 'site=installed/1.2.0'
}
installed_but_stopped() {
  new_case installed-stopped
  installed_site 1.2.0
  : > "$c/docker-stopped"
  mkdir -p "$c/docker/volumes/yato_postgres"
  look && found 'site=installed/1.2.0'
}
installed_elsewhere_on_disk() {
  new_case data-root
  installed_site 1.2.0
  : > "$c/docker-stopped"
  mkdir -p "$c/big/volumes/yato_postgres"
  printf '{\n  "data-root": "%s"\n}\n' "$c/big" > "$c/daemon.json"
  look && found 'site=installed/1.2.0'
}
pinned() {
  new_case pinned
  installed_site 1.2.0 YATO_TAG=1.1.0
  look && found 'site=installed/1.1.0'
}
unfinished() {
  new_case unfinished
  installed_site 1.2.3
  rm "${c:?}/volumes"
  look && found 'site=unfinished/'
}
unfinished_disk() {
  new_case unfinished-disk
  installed_site 1.2.3
  rm "${c:?}/volumes"
  echo 3417969 > "$c/free"
  look && found '! Only 3.5 GB of disk space is free. That may not be enough to finish.'
}
upgrade_disk() { new_case upgrade-disk; installed_site 1.2.0; echo 2929688 > "$c/free"; look; }
settings_lost() { new_case settings-lost; echo yato_postgres > "$c/volumes"; look; }
other_folder() {
  new_case other-folder
  echo yato_postgres > "$c/volumes"
  mkdir -p "$c/srv/yato"
  : > "$c/srv/yato/.env.production"
  echo "api 3001 $c/srv/yato" > "$c/containers"
  if look > "$c/said" 2>&1; then return 1; fi
  says "$c/said" "✗ YATO is installed in $c/srv, not in $c/opt. Run this instead: curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh -s -- --dir $c/srv Nothing has changed on this server."
}
from_checkout() {
  new_case from-checkout
  echo yato_postgres > "$c/volumes"
  mkdir -p "$c/src"
  : > "$c/src/.env.production"
  echo "api 3001 $c/src" > "$c/containers"
  look
}

ok "site: a database and its settings, is installed" installed
ok "site: Docker is stopped, its folder tells" installed_but_stopped
ok "site: Docker is stopped and keeps its data elsewhere, that folder tells" installed_elsewhere_on_disk
ok "site: a version pinned by hand, is the one that runs" pinned
ok "site: settings without a database, is an unfinished install" unfinished
ok "site: an unfinished install with little space left, warns and goes on" unfinished_disk
refused "site: an upgrade, needs 4 GB" "Only 3 GB of disk space is free. YATO needs 4 GB." upgrade_disk
refused_with "site: a database without settings, says where they belong" settings_lost \
  "YATO's database is here, but its settings file is missing." "opt/yato/.env.production"
ok "site: installed in another folder, gives the command for that one" other_folder
refused "site: started from a source folder, says which file to copy" "/src/.env.production" from_checkout

# ------------------------------------------------------------------- all of it together
three_problems() {
  new_case three-problems
  echo 1464844 > "$c/free"
  echo ghcr.io > "$c/silent"
  echo yato_postgres > "$c/volumes"
  look
}
only_looks() {
  new_case only-looks
  installed_site 1.2.0
  : > "$c/no-compose"
  find "$c/opt" -type f -exec md5sum {} + > "$c/before"
  look > /dev/null || return 1
  find "$c/opt" -type f -exec md5sum {} + | diff "$c/before" - || return 1
  # nothing that installs, starts, writes or removes
  ! grep -E 'apt-get|systemctl|compose .* (up|pull|rm)|docker (rm|volume rm|image rm)|sysctl|ufw|sudo (tee|cp|install|mkdir|chmod|rm)' "$c/calls"
}

refused_with "checks: several problems, lists all of them" three_problems \
  "Only 1.5 GB of disk space is free" "ghcr.io doesn't answer" "settings file is missing" \
  "Nothing has changed on this server."
ok "checks: change nothing" only_looks

newer_than() {
  new_case newer
  part newer <<'PART'
for pair in '1.10.0 1.9.0' '0.5.1 0.5.0' '2.0.0 1.99.99'; do newer $pair || echo "missed $pair"; done
for pair in '1.9.0 1.10.0' '1.2.3 1.2.3' '0.4.1 0.5.0'; do ! newer $pair || echo "wrong $pair"; done
PART
  part_plain newer > "$c/said" 2>&1 && [ ! -s "$c/said" ]
}
ok "versions: 1.10.0 is newer than 1.9.0, and equal is not newer" newer_than

done_testing
