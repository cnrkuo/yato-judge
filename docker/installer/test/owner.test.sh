#!/bin/sh
# The owner account: made by the installer before anybody else can register.
set -eu
. "$(dirname "$0")/harness.sh"

account() { printf '%s\n' "$@" | diff - "$c/account"; } # account <username> <e-mail> <password>: what the site got
nothing_started() { ! grep -q ' up -d ' "$c/calls"; }
settings_has() { grep -q "$1" "$c/opt/yato/.env.production"; }
owner_is() { # owner_is <username> <e-mail>: what the settings hold, and never the password
  [ "$(settings YATO_OWNER_USERNAME)/$(settings YATO_OWNER_EMAIL)" = "$1/$2" ] && ! settings_has s3cret ||
    { grep YATO_OWNER "$c/opt/yato/.env.production"; return 1; }
}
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
not_forgotten() { # the account is there, but the settings can't be written
  new_case not-forgotten
  part not-forgotten <<'PART'
save_owner() { echo 'tee: No space left on device'; return 1; }
main "$@"
PART
  YATO_OWNER_PASSWORD=s3cret-1 run_with "$c" /nonexistent sh "$c/not-forgotten.sh" --dir "$c/opt" --bundle "$bundle" \
    --yes --site-name Test --access lan --owner-username mrchen --owner-email mrchen@school.edu
}
says_it_was_made() { [ -s "$c/account" ] && ! grep -q 'The owner account was not made' "$tmp/out"; }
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
refused_and "owner: the account exists, but the settings can't be written, doesn't say it wasn't made" \
  "✗ The site did not start The disk is full." says_it_was_made not_forgotten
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
password_line_end() { # as from a file, or a YAML block
  new_case password-line-end
  ( export password="s3cret-1
"; given ) && account mrchen mrchen@school.edu s3cret-1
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
ok "owner: a password with a line end behind it, arrives without that" password_line_end
ok "owner: the password, is in no command, log, settings file or environment" password_nowhere

# ----------------------------------------------------------------------- the site refuses
refused_email() {
  new_site refused-email email "The site doesn't accept this e-mail address. Type another one." '' 'E-mail' 'mr.chen@school.edu\n' &&
    account mrchen mr.chen@school.edu s3cret-1 && showed '✓ Site started, owner account made'
}
refused_unknown() { # by a field that only a later API has: trying again wouldn't end
  new_case refused-unknown
  echo captcha > "$c/refuses"
  given
}
refused_unattended() {
  new_case refused-unattended
  echo email > "$c/refuses"
  given
}
refused_dropped() { owner_is mrchen ''; }
refused_both() {
  new_site refused-both 'username password' "doesn't accept this username" '' 'Username' 'chen\n' "doesn't accept this password" '' \
    'Password' 's3cret-2\n' 'again' 's3cret-2\n' && account chen mrchen@school.edu s3cret-2
}

ok "owner: the site refuses the e-mail, asks that one question again" refused_email
ok "owner: it refuses the name and then the password, asks each again" refused_both
refused_with "owner: the site refuses something the installer doesn't know, stops and shows it" refused_unknown \
  "✗ The owner account was not made" "refused captcha"
refused_with "owner: refused with nobody to ask, says why" refused_unattended "✗ The owner account was not made" \
  "The site doesn't accept the e-mail address mrchen@school.edu. Run the same command again with another --owner-email."
refused_and "owner: refused with nobody to ask, the next run doesn't start from it" "✗ The owner account was not made" \
  refused_dropped refused_unattended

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
# The same with the answers in flags, as when an unattended install is run again
# after it was stopped halfway.
nobody_yet() { # nobody_yet <case>: installed, nothing runs, and nobody has registered
  new_case "$1"
  installed_site 1.2.3
  rm "${c:?}/accounts" "${c:?}/containers"
}
given_database_off() {
  nobody_yet given-database-off
  given > "$c/said" 2>&1 && account mrchen mrchen@school.edu s3cret-1 && said '✓ Site started, owner account made'
}
given_no_tables() { # it was stopped between the database and the site
  new_case given-no-tables
  installed_site 1.2.3
  rm "${c:?}/accounts"
  echo 'postgres - x' > "$c/containers"
  : > "$c/no-tables"
  given > "$c/said" 2>&1 && account mrchen mrchen@school.edu s3cret-1 && said '✓ Site started, owner account made'
}
given_database_off_accounts() {
  new_case given-off-accounts
  installed_site 1.2.3
  rm "${c:?}/containers"
  given > "$c/said" 2>&1 && [ ! -e "$c/account" ] && unsaid mrchen && ! settings_has '^YATO_OWNER'
}
given_wrong_database_off() { nobody_yet given-wrong; given --owner-email mrchen; }
name_given_database_off() { # on a terminal, only the rest is asked
  nobody_yet name-given
  dialog "sh $installer --dir $c/opt --bundle $bundle --owner-username mrchen" "$start_key" '\n' \
    'E-mail' 'mrchen@school.edu\n' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' && hid Username &&
    account mrchen mrchen@school.edu s3cret-1
}
password_given_database_off() {
  nobody_yet password-given
  ( export YATO_OWNER_PASSWORD=s3cret-1
    dialog "sh $installer --dir $c/opt --bundle $bundle" "$start_key" '\n' 'Username' 'mrchen\n' \
      'E-mail' 'mrchen@school.edu\n' ) && hid 'Password' && hid "doesn't accept" && account mrchen mrchen@school.edu s3cret-1
}
nobody_yet_warning='! Nobody has an account yet, and whoever registers first owns the site. Register now:'
warned() {
  new_case warned
  quiet > "$c/said" 2>&1 && [ ! -e "$c/account" ] && said "$nobody_yet_warning"
}
warned_database_off() {
  nobody_yet warned-off
  quiet > "$c/said" 2>&1 && [ ! -e "$c/account" ] && said "$nobody_yet_warning"
}

# Typed after Enter, and then the installer stops: the next run asks for the rest only.
again() { dialog "sh $installer --dir $c/opt --bundle $bundle" "$@"; }
late_stopped() { # at the last question
  nobody_yet late-stopped
  again "$start_key" '\n' 'Username' 'mrchen\n' 'E-mail' 'mrchen@school.edu\n' 'Password' '\003' || true
  owner_is mrchen mrchen@school.edu || return 1
  again "isn't saved" '' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' "$apply_key" '\n' && hid Username && hid E-mail &&
    account mrchen mrchen@school.edu s3cret-1
}
late_stopped_between() {
  nobody_yet late-between
  again "$start_key" '\n' 'Username' 'mrchen\n' 'E-mail' '\003' || true
  owner_is mrchen '' || return 1
  again 'E-mail' 'mrchen@school.edu\n' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' "$apply_key" '\n' && hid Username &&
    account mrchen mrchen@school.edu s3cret-1
}
refused_stopped() { # the refused name isn't tried again
  new_site refused-stopped username "doesn't accept this username" '' 'Username' '\003' || true
  owner_is '' mrchen@school.edu || return 1
  again 'Username' 'chen\n' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' "$apply_key" '\n' && hid 'E-mail:' &&
    account chen mrchen@school.edu s3cret-1
}
corrected_stopped() { # and what was typed in its place isn't lost
  new_site corrected-stopped 'email password' "doesn't accept this e-mail" '' 'E-mail' 'mr.chen@school.edu\n' \
    "doesn't accept this password" '' 'Password' '\003' || true
  owner_is mrchen mr.chen@school.edu
}
typed_no_download() { # an installed site keeps its old settings until the new version is here, but these are nobody's yet
  new_case typed-no-download
  installed_site 1.2.0
  rm "${c:?}/accounts"
  echo 'no space left on device' > "$c/pull-fails"
  again 'Username' 'mrchen\n' 'E-mail' 'mrchen@school.edu\n' 'Password' 's3cret-1\n' 'again' 's3cret-1\n' \
    "$upgrade_key" '1\n' 'Site name' 'New\n' "$upgrade_key" '\n' || true
  showed '✗ YATO was not downloaded' && owner_is mrchen mrchen@school.edu && settings_has '^SITE_NAME="Test"'
}
email_saved_only() { # nobody can be asked for the name that was refused
  new_case email-saved-only
  installed_site 1.2.3 'YATO_OWNER_EMAIL="mrchen@school.edu"'
  rm "${c:?}/accounts"
  quiet
}

ok "owner: typed after Enter and stopped at the password, the next run asks for that only" late_stopped
ok "owner: typed after Enter and stopped in between, the next run asks for the rest" late_stopped_between
ok "owner: the site refuses the name and the installer is stopped, the next run asks for another" refused_stopped
ok "owner: the site refuses two answers and the installer is stopped, keeps the new one" corrected_stopped
ok "owner: typed before a download that fails, is kept and nothing else" typed_no_download
refused "owner: only the e-mail is saved, unattended, says what is missing" \
  "✗ --owner-username and YATO_OWNER_PASSWORD are missing. The last run stopped before it made the owner account, and the password isn't saved." \
  email_saved_only

# Only some of the three, and nobody to ask for the rest.
password_only() { ( export YATO_OWNER_PASSWORD=s3cret-1; quiet ); }
only_the_api() { grep -q -- '--wait api$' "$c/calls" && ! grep -q -- '--wait$' "$c/calls"; }
part_given_accounts() { # with the database on, such an answer isn't even looked at
  new_case part-given-accounts
  installed_site 1.2.3
  rm "${c:?}/containers"
  password_only > "$c/said" 2>&1 && [ ! -e "$c/account" ] && said '✓ Site started' && unsaid missing
}
part_given_nobody() { nobody_yet part-given-nobody; password_only; }
# A typed install that stopped too early: the settings have the name and the
# e-mail address, but never the password.
stopped_with_owner() { # stopped_with_owner <case>
  new_case "$1"
  installed_site 1.2.3 'YATO_OWNER_USERNAME="mrchen"' 'YATO_OWNER_EMAIL="mrchen@school.edu"'
  rm "${c:?}/accounts"
}
saved_no_password() { stopped_with_owner saved-no-password; quiet; }
saved_password() {
  stopped_with_owner saved-password
  password_only > "$c/said" 2>&1 && account mrchen mrchen@school.edu s3cret-1 && said '✓ Site started, owner account made'
}
saved_database_off() { stopped_with_owner saved-off; rm "${c:?}/containers"; quiet; }
owner_kept() { settings_has '^YATO_OWNER_USERNAME="mrchen"' && settings_has '^YATO_OWNER_EMAIL="mrchen@school.edu"'; }
nothing_forgotten() { nothing_started && owner_kept; }
closed_and_kept() { only_the_api && owner_kept; }

ok "owner: a site that has accounts, is not asked for one" has_accounts
ok "owner: an installed site without accounts, gets one" none_yet
ok "owner: the database was off during the checks, asks once it runs" database_off
ok "owner: the database was off, but the site has accounts, asks nothing" database_off_accounts
ok "owner: the database was off, unattended with all three answers, makes the account" given_database_off
ok "owner: the install was stopped before the site had tables, unattended, makes the account" given_no_tables
ok "owner: the database was off on a site that has accounts, makes none and keeps no answers" given_database_off_accounts
refused_and "owner: the database is off and an answer is wrong, changes nothing" "✗ --owner-email: That isn't an e-mail address." \
  nothing_started given_wrong_database_off
ok "owner: the database was off, the name is given, asks for the rest" name_given_database_off
ok "owner: the database was off, the password is given, asks for the rest" password_given_database_off
ok "owner: unattended without owner answers, ends with a warning" warned
ok "owner: the same while the database is off, ends with that warning too" warned_database_off
ok "owner: the database was off on a site that has accounts, one owner answer alone doesn't stop it" part_given_accounts
refused_and "owner: the database was off, one answer alone and no account, stops before the site opens" \
  "✗ The owner account was not made --owner-username and --owner-email are missing. The owner account needs all three" \
  only_the_api part_given_nobody
not_saved="YATO_OWNER_PASSWORD is missing. The last run stopped before it made the owner account mrchen, and the password isn't saved."
refused_and "owner: the last run had one, unattended without the password, changes nothing" "✗ $not_saved" \
  nothing_forgotten saved_no_password
ok "owner: the last run had one, unattended with the password, makes the account" saved_password
refused_and "owner: the last run had one and the database is off, stops before the site opens" \
  "✗ The owner account was not made $not_saved" closed_and_kept saved_database_off

# ------------------------------------------------------------ somebody else is faster
open_site() { # open_site <case>: it runs, and whoever registers first owns it
  new_case "$1"
  running_site 1.2.3
  rm "${c:?}/accounts"
}
overtaken='YATO is installed, but wang registered first and owns the site.'
way_out='If you know them, they can make you an administrator. If not, remove YATO and install it again:'
overtaken_typed() { # while the questions were answered
  open_site overtaken-typed
  echo wang > "$c/accounts-later"
  if dialog "sh $installer --dir $c/opt --bundle $bundle" 'Username' 'mrchen\n' 'E-mail' 'mrchen@school.edu\n' \
    'Password' 's3cret-1\n' 'again' 's3cret-1\n' "$apply_key" '\n'; then echo 'returned 0'; return 1; fi
  showed '✓ Site, certificate and judge work' "$overtaken" "$way_out" '/docs/diving-deeper/operating.md#removing-yato' &&
    hid 'is ready' && hid 'Sign in' && hid 'owner account made' && [ ! -e "$c/account" ] && ! settings_has '^YATO_OWNER'
}
overtaken_last() { # after the last look
  open_site overtaken-last
  echo wang > "$c/accounts-last"
  given
}
overtaken_same_name() { # so the site refuses ours, and another one wouldn't help
  open_site overtaken-same-name
  echo wang > "$c/accounts-last"
  echo username > "$c/refuses"
  given
}
overtaken_no_address() { # the site can't be opened yet, and this counts all the same
  open_site overtaken-no-address
  echo wang > "$c/accounts-last"
  YATO_OWNER_PASSWORD=s3cret-1 install --yes --site-name Test --access internet --domain judge.school.edu \
    --owner-username mrchen --owner-email mrchen@school.edu
}
not_overtaken() { # nobody was to be made here
  open_site not-overtaken
  echo wang > "$c/accounts-later"
  quiet > "$c/said" 2>&1 && unsaid wang && unsaid 'Nobody has an account yet'
}

ok "owner: somebody registers during the questions, says who owns the site" overtaken_typed
exits "owner: somebody registers just before, exits 1" 1 overtaken_last
refused "owner: somebody registers just before, says who owns the site" "$overtaken" overtaken_last
refused "owner: somebody registers just before with the same name, says who owns the site" "$overtaken" overtaken_same_name
refused_with "owner: the same while the DNS record is missing, says both" overtaken_no_address \
  "YATO is installed, but judge.school.edu doesn't lead here yet." "✗ wang registered first and owns the site. $way_out"
ok "owner: somebody registers and none was asked for, says nothing" not_overtaken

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
