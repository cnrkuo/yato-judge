#!/bin/sh
# The owner account: made by the installer before anybody else can register.
set -eu
. "$(dirname "$0")/harness.sh"

account() { printf '%s\n' "$@" | diff - "$c/account"; } # account <username> <e-mail> <password>: what the site got
settings_has() { grep -q "$1" "$c/opt/yato/.env.production"; }
order() { grep -n -m 1 -- "$1" "$c/calls" | cut -d : -f 1; } # order <command>: the line it is on
new_site() { # new_site <case> [<fields the site refuses> [<question> <typed>]…]: a typed install
  new_case "$1"; shift
  : > "$c/environment"
  if [ $# -gt 0 ]; then echo "$1" | tr ' ' '\n' > "$c/refuses"; shift; fi
  dialog "sh $installer --dir $c/opt --bundle $bundle --site-name Lab --access lan" \
    'Username' 'mrchen\n' 'E-mail' 'mrchen@school.edu\n' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' \
    "$install_key" '\n' "$@"
}
given() { ( export YATO_OWNER_PASSWORD="${password:-s3cret-1}"; quiet --owner-username mrchen --owner-email mrchen@school.edu "$@" ); }

# ------------------------------------------------------------------------- made in time
owner_before_web() {
  new_site before-web && account mrchen mrchen@school.edu s3cret-1 && showed '✓ Site started, owner account made' || return 1
  api=$(order '--wait api$') made=$(order 'exec -T api') all=$(order '--wait$')
  [ "$api" -lt "$made" ] && [ "$made" -lt "$all" ]
}
forgotten() { # they were kept for a run that is stopped before this
  new_site forgotten && ! settings_has '^YATO_OWNER' && settings_has '^SITE_NAME="Lab"'
}
stopped_before() { # the site doesn't start: the next run asks for the password only
  new_case stopped-before
  echo 'it broke' > "$c/up-fails"
  if given > "$c/said" 2>&1; then return 1; fi
  settings_has '^YATO_OWNER_USERNAME="mrchen"' && ! grep -q s3cret-1 "$c/opt/yato/.env.production" || return 1
  rm "${c:?}/up-fails"
  dialog "sh $installer --dir $c/opt --bundle $bundle" "$start_key" '\n' "isn't saved" '' \
    'Password' 's3cret-2\n' 'again' 's3cret-2\n' && account mrchen mrchen@school.edu s3cret-2
}

ok "owner: is made before the web app and Caddy start" owner_before_web
ok "owner: the account exists, the settings no longer hold its name and e-mail" forgotten
ok "owner: the site didn't start, the next run asks for the password only" stopped_before

# ------------------------------------------------------------------------- the password
odd="it's \"a\" \\ \$HOME \`id\` 密碼 100% "
odd_password() {
  new_case odd-password
  ( export password="$odd"; given ) && account mrchen mrchen@school.edu "$odd"
}
odd_password_typed() {
  new_case odd-password-typed
  typed=$(printf '%s' "$odd" | sed -e 's/\\/\\\\/g' -e 's/%/%%/g')
  dialog "sh $installer --dir $c/opt --bundle $bundle --site-name Lab --access lan" 'Username' 'mrchen\n' \
    'E-mail' 'mrchen@school.edu\n' 'Password' "$typed\n" 'again' "$typed\n" "$install_key" '\n' &&
    account mrchen mrchen@school.edu "$odd"
}
password_nowhere() { # given in the variable, and typed
  new_case nowhere
  : > "$c/environment"
  given || return 1
  nowhere || return 1
  new_site nowhere-typed && nowhere && ! grep -q s3cret-1 "$c/screen"
}
nowhere() {
  account mrchen mrchen@school.edu s3cret-1 || return 1
  [ -s "$c/environment" ] && [ -s "$c/yato.log" ] && [ -s "$c/calls" ] || return 1
  ! grep -rlF s3cret-1 "$c/environment" "$c/yato.log" "$c/calls" "$c/opt"
}

ok "owner: a password with quotes, \\, \$ and Chinese, arrives unchanged" odd_password
ok "owner: the same password typed, arrives unchanged" odd_password_typed
ok "owner: the password, is in no command, log, settings file or environment" password_nowhere

# ----------------------------------------------------------------------- the site refuses
refused_email() {
  new_site refused-email email "The site doesn't accept this e-mail address. Type another one." '' 'E-mail' 'mr.chen@school.edu\n' &&
    account mrchen mr.chen@school.edu s3cret-1 && showed '✓ Site started, owner account made'
}
refused_unattended() {
  new_case refused-unattended
  echo email > "$c/refuses"
  given
}
refused_both() {
  new_site refused-both 'username password' "doesn't accept this username" '' 'Username' 'chen\n' "doesn't accept this password" '' \
    'Password' 's3cret-2\n' 'again' 's3cret-2\n' && account chen mrchen@school.edu s3cret-2
}

ok "owner: the site refuses the e-mail, asks that one question again" refused_email
ok "owner: it refuses the name and then the password, asks each again" refused_both
refused_with "owner: refused with nobody to ask, says why" refused_unattended "✗ The owner account was not made" \
  "The site doesn't accept the e-mail address mrchen@school.edu. Run the same command again with another --owner-email."

# ------------------------------------------------------------------------ sites in use
has_accounts() {
  new_case has-accounts
  installed_site 1.2.0
  dialog "sh $installer --dir $c/opt --bundle $bundle" "$upgrade_key" '\n' && hid Username && hid Owner &&
    showed '✓ Site started' && [ ! -e "$c/account" ] && ! grep -q -- '--wait api' "$c/calls"
}
none_yet() {
  new_case none-yet
  installed_site 1.2.0
  rm "${c:?}/accounts"
  dialog "sh $installer --dir $c/opt --bundle $bundle" 'Username' 'mrchen\n' 'E-mail' 'mrchen@school.edu\n' \
    'Password' 's3cret-1\n' 'again' 's3cret-1\n' "$upgrade_key" '\n' && account mrchen mrchen@school.edu s3cret-1
}
database_off() { # only a running database tells whether there are accounts
  new_case database-off
  installed_site 1.2.3
  rm "${c:?}/accounts" "${c:?}/containers"
  dialog "sh $installer --dir $c/opt --bundle $bundle" "$start_key" '\n' 'Username' 'mrchen\n' \
    'E-mail' 'mrchen@school.edu\n' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' &&
    account mrchen mrchen@school.edu s3cret-1 && showed '✓ Site started, owner account made'
}
database_off_accounts() {
  new_case database-off-accounts
  installed_site 1.2.3
  rm "${c:?}/containers"
  dialog "sh $installer --dir $c/opt --bundle $bundle" "$start_key" '\n' && hid Username && [ ! -e "$c/account" ]
}
warned() {
  new_case warned
  quiet > "$c/said" 2>&1 && [ ! -e "$c/account" ] &&
    says "$c/said" '! Nobody has an account yet, and whoever registers first owns the site. Register now:'
}

ok "owner: a site that has accounts, is not asked for one" has_accounts
ok "owner: an installed site without accounts, gets one" none_yet
ok "owner: the database was off during the checks, asks once it runs" database_off
ok "owner: the database was off, but the site has accounts, asks nothing" database_off_accounts
ok "owner: unattended without owner answers, ends with a warning" warned

# --------------------------------------------------------------- the script in the API
# Against what the API of 0.4.1 answered.
if command -v node > /dev/null; then
  part owner-script <<'PART'
owner_script
PART
  sh "$c/owner-script.sh" > "$tmp/owner.js"
  cat > "$tmp/api.js" <<'JS'
const http = require('http');
const { spawnSync, spawn } = require('child_process');
const fs = require('fs');
const [, , script, status, answer, input] = process.argv;
const calls = [];
const server = http.createServer((request, response) => {
  let body = '';
  request.on('data', (part) => (body += part)).on('end', () => {
    calls.push([request.method, request.url, request.headers.authorization ?? '-', body].join(' '));
    response.writeHead(request.url === '/auth/logout' ? 200 : Number(status), { 'content-type': 'application/json' });
    response.end(request.url === '/auth/logout' ? '{}' : answer);
  });
});
server.listen(0, '127.0.0.1', () => {
  const code = fs.readFileSync(script, 'utf8').replaceAll('3001', String(server.address().port));
  const child = spawn(process.execPath, ['-e', code], { stdio: ['pipe', 'inherit', 'inherit'] });
  child.stdin.end(input);
  child.on('close', () => { for (const call of calls) console.log(call); server.close(); });
});
JS
  asks() { # asks <status> <answer> <what is printed…>
    status=$1 answer=$2; shift 2
    printf '%s\n' "$@" > "$tmp/want"
    node "$tmp/api.js" "$tmp/owner.js" "$status" "$answer" "$(printf 'mrchen\nm@school.edu\na"b\\ ')
" | diff "$tmp/want" -
  }
  registers='POST /auth/register - {"username":"mrchen","email":"m@school.edu","password":"a\"b\\ "}'
  script_owner() {
    asks 200 '{"token":"t0ken","user":{"id":1,"username":"mrchen","email":"m@school.edu","level":100}}' owner \
      "$registers" 'POST /auth/logout Bearer t0ken {}'
  }
  script_member() {
    asks 200 '{"token":"t0ken","user":{"id":2,"username":"mrchen","email":"m@school.edu","level":6}}' member \
      "$registers" 'POST /auth/logout Bearer t0ken {}'
  }
  script_invalid() {
    asks 400 '{"defined":true,"code":"BAD_REQUEST","status":400,"message":"Input validation failed","data":{"issues":[{"message":"email must be an email address (was \"mrchen@school\")","path":["email"]}]}}' \
      'refused email' "$registers"
  }
  script_taken() {
    asks 409 '{"defined":true,"code":"CONFLICT","status":409,"message":"This username is already registered","data":{"key":"register_username_taken","params":{}}}' \
      'refused username' "$registers"
  }
  script_other() {
    asks 500 '{"defined":false,"code":"INTERNAL_SERVER_ERROR","status":500,"message":"Internal server error"}' \
      'failed 500 Internal server error' "$registers"
  }
  ok "script: the first account, signs it out again" script_owner
  ok "script: not the first account, says so" script_member
  ok "script: a field the site refuses, names it" script_invalid
  ok "script: a name that is taken, names the field" script_taken
  ok "script: any other answer, passes it on" script_other
else
  echo "skip script: needs node"
fi

done_testing
