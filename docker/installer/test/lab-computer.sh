#!/bin/sh
# The page for lab computers does what it says: before its line, browsers on a
# Windows computer refuse the site, and after it they open it. For the release
# workflow, which gives it a machine of its own: the line changes what it trusts.
#
#   CI=1 sh docker/installer/test/lab-computer.sh      in Git Bash, as administrator
set -eu
cd "$(dirname "$0")/../../.."
[ -n "${CI:-}" ] || { echo 'This makes this very computer trust a new authority. If that is what you want, set CI=1.' >&2; exit 1; }
# Git Bash turns what looks like a path into a Windows one, also inside the page's line.
export MSYS_NO_PATHCONV=1
tmp=$(mktemp -d)
data=$(cygpath -lm "$tmp")/data # on a server, /data in Caddy's container
address=127.0.0.1
port=9515
failed=0
finished() {
  status=$?
  # shellcheck disable=SC2046 # one word per process
  kill $(jobs -p) 2> /dev/null || true
  if [ "$status$failed" != 00 ]; then tail -n 30 "$tmp"/*.log; exit 1; fi
}
trap finished EXIT

# ---------------------------------------------------- the site, with the installer's Caddyfile
sh docker/release.sh installer 1.2.3 | sed '$d' > "$tmp/lib.sh"
echo WEB_PORT=3000 > "$tmp/env"
(
  . "$tmp/lib.sh"
  work=$tmp env_file=$tmp/env
  open_settings
  tls_mode=internal domain='' lan_addr=$address
  render_caddyfile
) | sed -e "s|/data/|$data/|" -e '1s/$/\n\tdebug/' > "$tmp/Caddyfile"
cd "$tmp"
version=2.11.9 sum=ad93112d335ee687100c4c9f11bced16ca590377976b7fe7883882b9e797e472
curl -fsSLo caddy.zip "https://github.com/caddyserver/caddy/releases/download/v$version/caddy_${version}_windows_amd64.zip"
echo "$sum *caddy.zip" | sha256sum -c --quiet
"$(cygpath "$SYSTEMROOT")/System32/tar.exe" -xf caddy.zip caddy.exe # Git Bash may have no unzip
net.exe stop W3SVC > /dev/null 2>&1 || true # Windows' own web server, if it has port 80
./caddy.exe respond --listen 127.0.0.1:3000 --header 'Content-Type: text/html' --body '<title>The site</title>' > respond.log 2>&1 &
XDG_DATA_HOME=$data ./caddy.exe run --config Caddyfile --adapter caddyfile > caddy.log 2>&1 &
get() { curl -fsSv --retry 30 --retry-delay 1 --retry-all-errors -o "$1" "http://$address/$2" 2>> get.log; }
get trust.html trust
get ca.crt yato-ca.crt

# ------------------------------------------------------------- browsers, by remote control
ask() { curl -sS --retry 30 --retry-delay 1 --retry-connrefused -H 'Content-Type: application/json' "$@" 2>> driver.log | tee -a driver.log; }
value() { jq -r "$1" | tr -d '\r'; }
# Windows ignores case in the name of a variable, Git Bash doesn't.
driver() { printf '%s/%s' "$(cygpath "$(env | sed -n "s/^$1=//Ip")")" "$2"; }
visit() { # visit <driver> <what makes it work without a window>: $title, and $why there is none
  port=$((port + 1)) title= why='it did not start'
  "$1" --port="$port" >> driver.log 2>&1 &
  session=$(ask "http://127.0.0.1:$port/session" -d "{\"capabilities\":{\"alwaysMatch\":{\"acceptInsecureCerts\":false,$2}}}" |
    value '.value.sessionId // empty')
  [ -n "$session" ] || return 0
  for _try in 1 2 3; do # like somebody who opens the page again
    # Firefox returns an error. Chrome and Edge show a page, in the computer's language, with a code.
    why=$(ask "http://127.0.0.1:$port/session/$session/url" -d "{\"url\":\"https://$address/\"}" | value '.value.error // empty')
    why=$why$(ask "http://127.0.0.1:$port/session/$session/source" | grep -o 'ERR_CERT_[A-Z_]*' | head -n 1)
    title=$(ask "http://127.0.0.1:$port/session/$session/title" | value '.value | strings')
    [ "$title" != 'The site' ] || break
    sleep 1
  done
  ask -X DELETE "http://127.0.0.1:$port/session/$session" > /dev/null
}
edge() { visit "$(driver EdgeWebDriver msedgedriver.exe)" '"ms:edgeOptions":{"args":["--headless=new"]}'; }
chrome() { visit "$(driver ChromeWebDriver chromedriver.exe)" '"goog:chromeOptions":{"args":["--headless=new"]}'; }
firefox() { visit "$(driver GeckoWebDriver geckodriver.exe)" '"moz:firefoxOptions":{"args":["-headless"]}'; }
opens() { "$1"; echo "     $title $why"; [ "$title" = 'The site' ]; }
refuses() { "$1"; echo "     $title $why"; printf '%s' "$why" | grep -q 'ERR_CERT\|insecure certificate' && [ "$title" != 'The site' ]; }
ok() { echo "ok   $1"; }
fail() { echo "FAIL $1"; failed=1; }

for browser in edge chrome firefox; do
  if refuses "$browser"; then ok "$browser: before the line, refuses the site"; else fail "$browser: before the line, refuses the site"; fi
done
line=$(sed -n 's|.*<textarea[^>]*>\(.*\)</textarea>.*|\1|p' trust.html)
echo "     $line"
if [ -n "$line" ] && powershell.exe -NoProfile -Command "$line"; then ok 'page: its line, runs'; else fail 'page: its line, runs'; fi
for browser in edge chrome firefox; do
  if opens "$browser"; then ok "$browser: after the line, opens the site"; else fail "$browser: after the line, opens the site"; fi
done
exit "$failed"
