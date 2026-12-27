#!/bin/sh
# Tests docker/release.sh and the guard in docker/prod.sh.
#   sh docker/release.test.sh
# Names read "subject: scenario, result". Every case but the bundle's runs
# without Docker; the bundle's ask the real `docker compose` to read the result.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
failed=0

pass() { echo "ok   $1"; }
fail() { echo "FAIL $1"; cat "$tmp/out"; failed=1; }
ok() { # ok <name> <command…>: the command succeeds
  name=$1; shift
  if "$@" > "$tmp/out" 2>&1; then pass "$name"; else fail "$name"; fi
}
exits() { # exits <name> <status> <command…>: exactly this status
  name=$1 want=$2 got=0; shift 2
  "$@" > "$tmp/out" 2>&1 || got=$?
  if [ "$got" = "$want" ]; then pass "$name"; else fail "$name (status $got)"; fi
}
refused() { # refused <name> <message> <command…>: fails, and says why
  name=$1 message=$2; shift 2
  if ! "$@" > "$tmp/out" 2>&1 && grep -qF -- "$message" "$tmp/out"; then pass "$name"; else fail "$name"; fi
}

# ------------------------------------------------------------- version rules
version_is() { [ "$(sh docker/release.sh version "$1")" = "$2" ]; }
latest() { # latest <version> <tag…>
  v=$1; shift
  for t in "$@"; do printf '0000\trefs/tags/%s\n' "$t"; done | sh docker/release.sh is-latest "$v"
}

ok "version: a vX.Y.Z tag, gives X.Y.Z" version_is refs/tags/v1.2.3 1.2.3
ok "version: a branch, gives 0.0.0" version_is refs/heads/master 0.0.0
ok "version: a pull request, gives 0.0.0" version_is refs/pull/7/merge 0.0.0
refused "version: a pre-release tag, is refused" "not a vX.Y.Z tag" sh docker/release.sh version refs/tags/v1.2.0-rc1
refused "version: a two-part tag, is refused" "not a vX.Y.Z tag" sh docker/release.sh version refs/tags/v1.2
refused "version: tag v0.0.0, is refused" "unreleased build" sh docker/release.sh version refs/tags/v0.0.0

exits "is-latest: 1.10.0 after 1.9.0, is latest" 0 latest 1.10.0 v1.9.0 v1.10.0
exits "is-latest: a patch to an older line, is not latest" 1 latest 1.1.1 v1.1.0 v1.1.1 v1.2.0
exits "is-latest: higher tags that are not releases, are ignored" 0 latest 1.2.0 v1.2.0 v2.0.0-rc1 nightly

# ------------------------------------------------------------------- bundle
printf '%s\n' POSTGRES_PASSWORD=t RABBITMQ_PASSWORD=t SESSION_SECRET=t \
  PROXY_SECRET=yato_proxy_test_0123456789abcdef0123456789 \
  JUDGE_TOKEN=yato_judge_test_0123456789abcdef0123456789 > "$tmp/env"
mkdir "$tmp/x"
sh docker/release.sh bundle 1.2.3 "$tmp/dist" > "$tmp/out" 2>&1 &&
  tar -xzf "$tmp/dist/yato-v1.2.3.tar.gz" -C "$tmp/x" || fail "bundle: version 1.2.3, builds"

config() { # config <compose file> <jq filter>: fails if Compose cannot read it
  env -u YATO_IMAGES -u YATO_TAG docker compose -f "$1" --env-file "$tmp/env" config --format json > "$tmp/config" &&
    jq -S "$2" "$tmp/config"
}
files() { [ "$(cd "$tmp/x" && find . -type f | LC_ALL=C sort | tr '\n' ' ')" = \
  "./yato/LICENSE ./yato/caddy/certs/.keep ./yato/compose.prod.yaml ./yato/docker/prod.sh ./yato/docker/yato.sh ./yato/judge/seccomp.json " ]; }
empty_cert_mount() { [ -f "$tmp/x/yato/caddy/certs/.keep" ] && [ ! -s "$tmp/x/yato/caddy/certs/.keep" ]; }
installer_joined() { sh docker/release.sh installer 1.2.3 | cmp - "$tmp/dist/install.sh"; }
ends_with_main() { [ "$(tail -n 1 "$tmp/dist/install.sh")" = 'main "$@"' ]; }
command_in_bundle() {
  [ -x "$tmp/x/yato/docker/yato.sh" ] && cmp "$tmp/x/yato/docker/yato.sh" "$tmp/dist/install.sh"
}
installer_stamped() {
  [ -x "$tmp/dist/install.sh" ] &&
    grep -qx 'version=1.2.3' "$tmp/dist/install.sh" &&
    ! grep -q '@VERSION@' "$tmp/dist/install.sh"
}
# In this version's guide, where its messages and the page for lab computers send people.
links_exist() {
  links=$(sed 's/\$guide/getting-started.md/g' "$tmp/dist/install.sh" |
    grep -oE '((diving-deeper|reference)/)?[a-z-]+\.md(#[a-z0-9-]+)?' | sort -u)
  [ "$(printf '%s\n' "$links" | grep -c '#')" -ge 3 ] || { echo "found only: $links"; return 1; }
  for link in $links; do
    page=docs/${link%%#*}
    [ -f "$page" ] || { echo "no page: $link"; return 1; }
    case $link in *#*) ;; *) continue ;; esac
    sed -n 's/^##* //p' "$page" | tr 'A-Z' 'a-z' | sed -e 's/[^a-z0-9 -]//g' -e 's/ /-/g' |
      grep -qxF -- "${link#*#}" || { echo "no heading: $link"; return 1; }
  done
}
caddy_only_in_profile() {
  { cat "$tmp/env"; echo COMPOSE_PROFILES=caddy; } > "$tmp/env-caddy"
  with=$(docker compose -f "$tmp/x/yato/compose.prod.yaml" --env-file "$tmp/env-caddy" config --services) &&
    without=$(docker compose -f "$tmp/x/yato/compose.prod.yaml" --env-file "$tmp/env" config --services) &&
    printf '%s\n' "$with" | grep -qx caddy &&
    ! printf '%s\n' "$without" | grep -qx caddy
}
published() {
  config "$tmp/x/yato/compose.prod.yaml" '[.services.api, .services.web, .services.judge] | map(.image) ==
    ["ghcr.io/cnrkuo/yato-judge/api:1.2.3","ghcr.io/cnrkuo/yato-judge/web:1.2.3","ghcr.io/cnrkuo/yato-judge/judge:1.2.3"]' |
    grep -qx true
}
installer_downloads() { # although a version is held by hand in the settings, and most of those are missing
  mkdir "$tmp/new" && cp -R "$tmp/x/yato" "$tmp/new/yato" && echo YATO_TAG=0.1.0 > "$tmp/settings" || return 1
  sed '$d' "$tmp/dist/install.sh" > "$tmp/lib.sh"
  sh -c '. "$1"; work=$2 sudo= tls_mode=proxy; new_images config --images' sh "$tmp/lib.sh" "$tmp" > "$tmp/images" || return 1
  printf 'ghcr.io/cnrkuo/yato-judge/%s:1.2.3\n' api judge web > "$tmp/want"
  grep yato-judge "$tmp/images" | LC_ALL=C sort | diff "$tmp/want" -
}
caddy_cert_mount() {
  { cat "$tmp/env"; echo COMPOSE_PROFILES=caddy; } > "$tmp/env-caddy"
  env -u YATO_IMAGES -u YATO_TAG docker compose -f "$tmp/x/yato/compose.prod.yaml" \
    --env-file "$tmp/env-caddy" config --format json > "$tmp/config" &&
    jq -S '.services.caddy.volumes | map(select(.target == "/certs")) |
      length == 1 and .[0].read_only == true and
      (.[0].source | endswith("/caddy/certs") or . == "./caddy/certs")' "$tmp/config" | grep -qx true
}
otherwise_unchanged() {
  config compose.prod.yaml 'del(.services[].image, .services[].build, .secrets)' > "$tmp/want" &&
    config "$tmp/x/yato/compose.prod.yaml" 'del(.services[].image)' > "$tmp/got" &&
    diff "$tmp/want" "$tmp/got"
}

ok "bundle: contents, are the six files a server needs" files
ok "bundle: has an empty certificate mount" empty_cert_mount
ok "bundle: Caddy mounts only its own certificate directory" caddy_cert_mount
ok "bundle: writes install.sh for the version" installer_stamped
ok "bundle: install.sh, is the parts of docker/installer in one file" installer_joined
ok "bundle: install.sh, runs only once its last line has arrived" ends_with_main
ok "bundle: install.sh, every page and heading it links to exists" links_exist
ok "bundle: holds the same file as the server's yato command" command_in_bundle
ok "bundle: compose runs Caddy only in its profile" caddy_only_in_profile
ok "bundle: its compose file, names the published images of that version" published
ok "bundle: its compose file, differs from the checkout's only in images and builds" otherwise_unchanged
ok "bundle: the installer, downloads the images of its own version" installer_downloads

# ------------------------------------------------- stand-ins for the commands
mkdir "$tmp/bin"
cat > "$tmp/bin/docker" <<'STUB'
#!/bin/sh
echo "docker $*" >> "$CALLS"
case "$1 $2" in
  "volume ls")
    [ -z "${DOCKER_FAILS:-}" ] || { echo 'Cannot connect to the Docker daemon' >&2; exit 1; }
    echo "${VOLUME:-}" ;;
  "image inspect") echo "YATO_VERSION=${STAMP:-}" ;;
  "manifest inspect") cat "$MANIFESTS/$(basename "$4")" ;;
esac
STUB
cat > "$tmp/bin/git" <<'STUB'
#!/bin/sh
[ -z "${GIT_FAILS:-}" ] || exit 128
for t in ${TAGS:-}; do printf '0000\trefs/tags/%s\n' "$t"; done
STUB
cat > "$tmp/bin/gh" <<'STUB'
#!/bin/sh
echo "gh $*" >> "$CALLS"
[ "$1 $2" != "release view" ] || [ -n "${EXISTS:-}" ]
STUB
chmod +x "$tmp/bin/docker" "$tmp/bin/git" "$tmp/bin/gh"

# ------------------------------------------------------------------- prod.sh
prod() { # prod <env file> <existing volume> [<argument>…]
  : > "$tmp/calls"
  env_file=$1 volume=$2; shift 2
  env PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" ENV_FILE="$env_file" VOLUME="$volume" sh docker/prod.sh "$@"
}
started() { grep -q ' up -d ' "$tmp/calls"; }
no_side_effects() { ! prod "$tmp/absent" yato_postgres && [ ! -e "$tmp/absent" ] && ! started; }
first_install() { prod "$tmp/first" "" && [ -s "$tmp/first" ] && started; }
upgrade() { printf 'PROXY_SECRET=t\n' > "$tmp/kept" && prod "$tmp/kept" yato_postgres && started; }
other_project() { COMPOSE_PROJECT_NAME=lab prod "$tmp/lab" lab_postgres; }
unreachable_docker() { # unreachable_docker [<argument>]
  ! DOCKER_FAILS=yes prod "$tmp/unasked" "" "$@" > "$tmp/said" 2>&1 &&
    grep -qF "Cannot ask Docker" "$tmp/said" && [ ! -e "$tmp/unasked" ] && ! started
}

only_the_file() { # the installer saves the answers before it installs Docker, and has looked for a database itself
  DOCKER_FAILS=yes prod "$tmp/early" "" --env-only --no-database > "$tmp/said" 2>&1 && [ -s "$tmp/early" ] && ! started &&
    [ "$(cat "$tmp/said")" = "Created $tmp/early with new secrets." ] || { cat "$tmp/said"; return 1; }
}

ok "prod.sh: Docker cannot be asked, writes no env file and starts nothing" unreachable_docker
ok "prod.sh: --env-only when Docker cannot be asked, writes no env file either" unreachable_docker --env-only
ok "prod.sh: --no-database before Docker is there, writes the file and doesn't complain" only_the_file
refused "prod.sh: --env-only, still guards a lost env file" \
  "is missing, but the volume yato_postgres already exists" prod "$tmp/lost" yato_postgres --env-only
refused "prod.sh: --no-database although Docker shows one, still guards a lost env file" \
  "is missing, but the volume yato_postgres already exists" prod "$tmp/lost" yato_postgres --env-only --no-database
refused "prod.sh: env file lost but data kept, is refused" \
  "is missing, but the volume yato_postgres already exists" prod "$tmp/lost" yato_postgres
ok "prod.sh: refusal, writes no env file and starts nothing" no_side_effects
ok "prod.sh: first install, writes the env file and starts" first_install
ok "prod.sh: upgrade with its env file, starts" upgrade
refused "prod.sh: another project name, guards that project's volume" "volume lab_postgres" other_project

# ---------------------------------------------------------- how much there is to download
# What `docker manifest inspect -v` prints: a list with every platform, or one
# entry when there is only one. manifest <image> <digest>:<MB>…
manifest() {
  file=$tmp/manifests/$1; shift
  layers=
  for layer in "$@"; do
    layers="$layers${layers:+,}{\"digest\":\"sha256:${layer%:*}\",\"size\":${layer#*:}000000}"
  done
  entry="{\"Descriptor\":{\"platform\":{\"os\":\"linux\",\"architecture\":\"amd64\"}},\"OCIManifest\":{\"layers\":[$layers]}}"
  other='{"Descriptor":{"platform":{"os":"linux","architecture":"arm64"}},"OCIManifest":{"layers":[{"digest":"sha256:arm","size":900000000}]}}'
  case $file in *web*) echo "$entry" ;; *) echo "[$entry,$other]" ;; esac > "$file"
}
said=$(sed -n "s/^download_size='\(.*\) GB'$/\1/p" docker/installer/review.sh)
size() { # size <GB, all in all>
  rm -rf "${tmp:?}/manifests"
  mkdir "$tmp/manifests"
  manifest postgres:18-alpine pg:120
  manifest rabbitmq:4-alpine mq:90
  manifest caddy:2-alpine caddy:30
  manifest api:1.2.3 node:300 api:10
  manifest web:1.2.3 node:300 web:20
  manifest judge:1.2.3 "judge:$(awk -v all="$1" 'BEGIN { print all * 1000 - 570 }')"
  env PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" MANIFESTS="$tmp/manifests" sh docker/release.sh size 1.2.3
}
size_fits() { [ "$(size "$said")" = "An install downloads $said GB, and the installer says so." ]; }
size_off() { # off <factor>: one line that GitHub shows on the run
  real=$(awk -v said="$said" -v by="$1" 'BEGIN { printf "%.1f", said * by }')
  [ "$(size "$real")" = "::warning file=docker/installer/review.sh::An install downloads $real GB, but the installer says $said GB. Change download_size." ]
}
size_unknown() {
  size "$said" > /dev/null
  rm "${tmp:?}/manifests/caddy:2-alpine"
  env PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" MANIFESTS="$tmp/manifests" sh docker/release.sh size 1.2.3
}

ok "size: as the installer says, counts shared layers once and one platform" size_fits
ok "size: much more than the installer says, warns on the run" size_off 1.4
ok "size: much less than the installer says, warns on the run" size_off 0.6
refused "size: the registry doesn't answer, says for which image" "docker.io/library/caddy:2-alpine" size_unknown

# ------------------------------------------------------------------- publish
publish() { # publish <version> <version stamped in the web image> <tags on origin>
  : > "$tmp/calls"
  env PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" STAMP="$2" TAGS="$3" sh docker/release.sh publish "$1" "$tmp/b.tar.gz"
}
pushed() { sed -n 's|^docker push ghcr.io/cnrkuo/yato-judge/||p' "$tmp/calls" | tr '\n' ' '; }
called() { grep -q -- "^$1" "$tmp/calls"; }

newest_images() { publish 1.2.0 1.2.0 "v1.1.0 v1.2.0" &&
  [ "$(pushed)" = "api:1.2.0 web:1.2.0 judge:1.2.0 api:latest web:latest judge:latest " ]; }
older_images() { publish 1.1.1 1.1.1 "v1.1.1 v1.2.0" && [ "$(pushed)" = "api:1.1.1 web:1.1.1 judge:1.1.1 " ]; }
newest_release() { publish 1.2.0 1.2.0 v1.2.0 && called "gh release create v1.2.0 $tmp/b.tar.gz .*--latest=true"; }
older_release() { publish 1.1.1 1.1.1 "v1.1.1 v1.2.0" && called "gh release create v1.1.1 .*--latest=false"; }
rerun() { EXISTS=yes publish 1.2.0 1.2.0 v1.2.0 &&
  called "gh release upload v1.2.0 $tmp/b.tar.gz $tmp/install.sh --clobber" && ! called "gh release create"; }
installer_uploaded() {
  publish 1.2.0 1.2.0 v1.2.0 && called "gh release create v1.2.0 $tmp/b.tar.gz $tmp/install.sh"
}
install_line() {
  publish 1.2.0 1.2.0 v1.2.0 &&
    grep -qF 'curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh' "$tmp/calls"
}
left_as_draft() { EXISTS=yes publish 1.2.0 1.2.0 v1.2.0 && called "gh release edit v1.2.0 --draft=false --latest=true"; }
nothing_pushed_saying() { # nothing_pushed_saying <message> <command…>
  message=$1; shift
  ! "$@" > "$tmp/said" 2>&1 && grep -qF -- "$message" "$tmp/said" && [ -z "$(pushed)" ]
}
no_tag_list() { GIT_FAILS=yes publish 1.1.1 1.1.1 ""; }

ok "publish: the newest release, pushes its version and latest" newest_images
ok "publish: a patch to an older line, pushes only its version" older_images
ok "publish: the newest release, is marked latest on GitHub" newest_release
ok "publish: a patch to an older line, is not marked latest" older_release
ok "publish: a re-run after the release exists, replaces the bundle" rerun
ok "publish: uploads install.sh with the bundle" installer_uploaded
ok "publish: the notes, carry the one-line install" install_line
ok "publish: a re-run over a draft left behind, publishes it" left_as_draft
ok "publish: a web image of another version, pushes nothing" \
  nothing_pushed_saying "was not built as version 1.2.0" publish 1.2.0 0.0.0 v1.2.0
ok "publish: tags cannot be listed, pushes nothing" nothing_pushed_saying "cannot list the tags" no_tag_list
refused "publish: the dry-run version, is refused" "dry run" publish 0.0.0 0.0.0 ""

exit "$failed"
