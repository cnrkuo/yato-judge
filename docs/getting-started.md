# Getting started with YATO Judge

This tutorial follows one contest from an empty server to a finished scoreboard. The installer turns the server into a running site. You need a domain name only for a site on the internet. Run the commands on the server. Open the pages in your browser.

## Starting YATO on a server

- You learn one command that installs YATO, and the questions that it asks.
- You learn how lab computers start to trust the site.
- You learn one command that tells you if everything works.
- You learn where the secrets are, and how to run a downloaded bundle by hand.

### Running the installer

One command turns a fresh server into a running site. The server needs:

- Ubuntu 22.04, 24.04 or 26.04, or Debian 12 or 13
- a 64-bit Intel or AMD processor
- 2 GB of memory
- 6 GB of free disk space

Run this command on the server, through SSH:

```sh
curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
```

If the server does not have `curl`, it usually has `wget`. Then use `wget -qO-` in place of `curl -fsSL`. If the server does not have `sudo`, first become root with `su -`.

The installer examines the server before it asks a question, and it names each problem that prevents the installation. Then it asks some questions and shows the answers on one screen. Nothing on the server changes until you press Enter on that screen.

```text
Ready to install. Nothing has changed on this server yet.

  1  Site name   Springfield Judge
  2  Used from   the school network
  3  Address     https://192.168.10.5
  4  HTTPS       certificate made on this server
  5  Time zone   Asia/Taipei
  6  Owner       teacher (teacher@school.edu)

This will:
  - install Docker
  - download YATO, about 1.1 GB
  - lift an Ubuntu restriction that stops the judge's sandbox
It takes about 4 minutes on a fast connection.

Press Enter to install, or type a number to change a line:
```

After you press Enter, the installer installs Docker if the server does not have it. It downloads YATO into `/opt/yato` and starts the site. Then it opens the site once, in the same way as a visitor. It says that the site is ready only when people can open it. Otherwise, it says what is missing and what to do about it.

If an installation stops before it is complete, run the same command again to continue. You must type the owner's password again, but no other answer.

### Answering its questions

1. **Site name** is the name that every page shows. It can be in any language.
2. **Who will use the site** decides the address and the certificate:
   - A site for the school network opens at the server's own address, or at a name in the school's DNS.
   - A site on the internet needs a domain name.
   - With "both", lab computers connect directly to the server under the same name. Thus you can [tie accounts to them](#tying-accounts-to-lab-machines).
3. **Time zone** is for contest times. The installer uses the time zone of the server. It asks only when the server runs on UTC, as rented servers do.
4. **The owner account** manages the whole site. The installer makes this account before anyone else can open the site.

HTTPS needs no question. A site on the internet gets a free certificate from Let's Encrypt. A site for the school network makes its own certificate, and the [lab computers](#lab-computers) must trust it once. To use something different, change line 4 of the screen. The other choices are:

- your own certificate files
- another certificate authority
- [another web server](#behind-another-web-server) that already runs on the server

A name needs a DNS record that leads to the server. If the record is missing, the screen shows it, ready to copy. You can install first and add the record later. After the name leads to the server, run `yato status`. The site then asks for its certificate immediately.

The network can lend an address to the server. Such an address can change, for example after a power cut, and then nobody finds the site. The screen warns you about such an address. Ask the person who runs the network for an address that does not change.

If the address changed already, `yato status` says so. Run the installer again and type 3 to select the new address. Lab computers that trust the site continue to trust it.

### Lab computers

No browser knows a certificate that the server made. Thus each lab computer shows a warning until it trusts the site. A site with a certificate from Let's Encrypt does not need this.

**On a Windows computer,** open `http://<address>/trust`, where `<address>` is the site's IP address or name. The page has two steps. First, start a terminal as administrator. Then paste one line into it. After you close every browser window, Edge, Chrome and Firefox open the site without a warning.

**A lab that restores its computers at every start** also loses this trust each time. Do the steps once in the image that the lab restores the computers from.

**All computers of a Windows domain** can get the certificate from the server that manages them:

1. Download `http://<address>/yato-ca.crt`.
2. In the Group Policy editor, open *Computer Configuration → Policies → Windows Settings → Security Settings → Public Key Policies*.
3. Right-click *Trusted Root Certification Authorities*.
4. Select *Import*, then select the file.

The computers apply the certificate at their next start.

**On a Mac,** run these two commands:

```sh
curl -fsSo /tmp/yato-ca.crt http://<address>/yato-ca.crt
sudo security add-trusted-cert -d -k /Library/Keychains/System.keychain /tmp/yato-ca.crt
```

**On Linux,** Firefox and Chrome use their own certificate lists instead of the system's list. A policy file can add certificates to these lists. Run these commands as root, with the site's address in the first line. They replace a `policies.json` that Firefox already has.

```sh
site=192.168.10.5
mkdir -p /etc/firefox/policies /etc/opt/chrome/policies/managed /etc/chromium/policies/managed
curl -fsSo /etc/firefox/policies/yato-ca.crt "http://$site/yato-ca.crt"
echo '{"policies":{"Certificates":{"Install":["/etc/firefox/policies/yato-ca.crt"]}}}' > /etc/firefox/policies/policies.json
echo "{\"CACertificates\":[\"$(grep -v CERTIFICATE /etc/firefox/policies/yato-ca.crt | tr -d '\n')\"]}" |
  tee /etc/opt/chrome/policies/managed/yato.json > /etc/chromium/policies/managed/yato.json
```

The file comes through plain HTTP, so a person who controls the network could supply a different file. To make sure that it is the file from your server, compare its SHA-256. On the server, `yato status` shows it. On a Windows computer that ran the line from the page, `certutil -hashfile C:\Windows\Temp\yato-ca.crt SHA256` shows it.

A computer that trusts the file accepts every certificate that the server signs, for any site. Thus protect the server and its backups well. As an alternative, give the site a name on the internet, where Let's Encrypt signs its certificate.

### Checking that it runs

`yato status` tells you if people can use the site. It opens the address in the same way as a visitor. It also asks the site if the site hears from the judge.

```text
$ yato status
Springfield Judge, YATO X.Y.Z
  ✓ https://192.168.10.5 opens
  ✓ The certificate made here is valid until 24 December 2036
  ✓ The judge is ready
  ✓ 42 GB of disk space free

The file yato-ca.crt, which lab computers trust, has this SHA-256:
  8d7f76d3c1845545c47ad09492dd9d8cbb2957c1de609c4fed726fa268a8dde5
```

If something does not work, `yato status` says what is wrong and how to continue. `yato logs` shows the latest log messages of the site, and `yato help` lists the other commands. To change an answer or to upgrade, run the installer again. It first shows the current settings on the same screen.

### Installing without questions

A script can also install YATO. Every answer has a flag, and `--yes` takes the default for the other answers. If an answer is missing and has no default, the installer names it before anything changes. The owner's password comes from the variable `YATO_OWNER_PASSWORD`, because every user of a server can see the flags of its programs.

```sh
curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh |
  YATO_OWNER_PASSWORD='<password>' sh -s -- --yes --access lan --site-name 'Springfield Judge' \
    --owner-username teacher --owner-email teacher@school.edu
```

[Installer flags](reference/configuration.md#installer-flags) lists all of them.

### Ubuntu 24.04 needs one kernel setting first

Ubuntu 24.04 needs one kernel setting for the judge's sandbox. The judge runs every submission inside an isolated jail that uses Linux user namespaces. On Ubuntu 24.04 and later, AppArmor blocks unprivileged user namespaces by default, and the judge refuses to start without them. The installer applies the setting itself. For a manual installation, run these commands once. They apply to the whole machine.

```sh
# Ubuntu 24.04 or later only: the judge's sandboxes need unprivileged
# user namespaces, which AppArmor otherwise blocks.
echo 'kernel.apparmor_restrict_unprivileged_userns = 0' | sudo tee /etc/sysctl.d/99-yato.conf
sudo sysctl --system
```

### Running a downloaded bundle by hand

The bundle's script starts the whole site on one machine, without the installer. It starts five services together:

- `web` shows the pages.
- `api` handles every request.
- PostgreSQL stores problems and submissions.
- RabbitMQ carries the queued work.
- `judge` runs student code.

If the installer configured HTTPS, Caddy is the sixth service. The first run takes a few minutes while Docker downloads the images.

Download `yato-vX.Y.Z.tar.gz` from the [Releases page](https://github.com/cnrkuo/yato-judge/releases) and run its script.

```sh
# From a published release:
tar -xzf yato-vX.Y.Z.tar.gz
sh yato/docker/prod.sh
```

```sh
# From a clone instead of a release:
git clone https://github.com/cnrkuo/yato-judge.git
cd yato-judge
sh docker/prod.sh
```

A site that you start in this way has no HTTPS and no owner yet. Next, read [Serving the site through TLS](#serving-the-site-through-tls) and [Creating the owner account](#creating-the-owner-account). `sh yato/docker/yato.sh status` checks this site like any other site. Docker also lists the services with their state. Each service should show `healthy`.

```sh
# Inside the folder with compose.prod.yaml:
docker compose -f compose.prod.yaml --env-file .env.production ps
```

### Keeping the secrets file

One file holds every secret of the site:

- the database and queue passwords
- the session secret
- the proxy secret
- the judge's token

On its first run, `docker/prod.sh` generates these secrets from random bytes and writes them into `.env.production`. Only the owner of that file can read it. The installer keeps the file at `/opt/yato/yato/.env.production`. It adds its answers to the file, such as `SITE_NAME`, the `YATO_*` keys and Caddy's settings.

An upgrade uses the same file, so keep a copy with your database backups. `docker/prod.sh` refuses to write new secrets when a database already exists. Thus, if you lose the file, you must start again with an empty database.

```dotenv
# .env.production, generated on the first run. Keep it: it holds every
# secret, and an upgrade reuses it.
POSTGRES_PASSWORD=<generated>
RABBITMQ_PASSWORD=<generated>
SESSION_SECRET=<generated>
PROXY_SECRET=<generated>
JUDGE_TOKEN=yato_judge_<generated>
WEB_BIND=127.0.0.1
WEB_PORT=3000
COOKIE_SECURE=true
SITE_NAME=YATO Judge
SITE_TIMEZONE=Asia/Taipei
```

## Serving the site through TLS

- You learn why the site must run behind a TLS reverse proxy.
- You learn how the installer serves HTTPS, and what a manual installation needs instead.
- You learn how to put YATO behind a web server that already runs.
- You learn when to set `TRUSTED_PROXIES`.

### Why the site needs a proxy

Visitors must reach the site through HTTPS. Students log in with passwords and keep a session cookie. Neither the password nor the cookie should ever travel without encryption. YATO serves plain HTTP on `127.0.0.1:3000`, and the proxy in front of it does the encryption. The generated `.env.production` already sets `COOKIE_SECURE=true`, which limits the session cookie to HTTPS.

In the `auto`, `files` and `internal` modes, the installer's Caddy service does this for you. It runs on the host's network, binds ports 80 and 443, and forwards requests to `127.0.0.1:3000`. It belongs to the `caddy` compose profile. The installer enables this profile in `.env.production` with `COMPOSE_PROFILES=caddy`. Without the profile, the service does not run.

If ports 80 and 443 belong to another web server, use the `proxy` mode instead. [Behind another web server](#behind-another-web-server) describes it.

### Pointing a domain at the site

Caddy forwards your domain to YATO. It gets a certificate for the domain and renews the certificate itself. Thus the block below is the whole configuration for a manual installation.

The installer writes an equivalent Caddyfile into `/opt/yato/yato/caddy/Caddyfile`, with the options of the selected mode. The `files` mode adds the certificate paths. The `internal` mode adds Caddy's own certificate authority.

`max_size` lets large testdata archives through. It must be as large as `MAX_UPLOAD_MB`, which is 256 by default.

```caddyfile
# /etc/caddy/Caddyfile
yato.example.net {
    encode zstd gzip

    request_body {
        max_size 256MiB
    }

    reverse_proxy 127.0.0.1:3000
}
```

### Behind another web server

A server that already shows the school's other pages can also host YATO. The other web server keeps ports 80 and 443 and handles HTTPS. It forwards the visitors of YATO's name to YATO. The installer offers this mode when it finds that the ports are in use. The mode is also the last choice behind line 4 of the screen, and its flag is `--tls proxy`. The other web server then needs settings such as these for nginx:

```nginx
server {
    listen 443 ssl;
    server_name judge.school.edu;
    ssl_certificate     /etc/ssl/judge.school.edu.pem;
    ssl_certificate_key /etc/ssl/judge.school.edu.key;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;          # verdicts appear as they come in
        client_max_body_size 256m;    # as large as MAX_UPLOAD_MB
    }
}
```

Caddy sends the same headers by default, so the block [above](#pointing-a-domain-at-the-site) is sufficient.

If the other web server is on the same machine, it can use `127.0.0.1:3000`. If it is on another machine or in a container, it must send visitors to the server's own address instead, such as `http://192.168.10.5:3000`. Give the installer the address of that other machine, or `gateway` for a container. The installer then opens the port to every network.

To open the port on one address only, set `WEB_BIND` in `.env.production` to that address. Then run the installer again. If port 3000 is in use, the installer selects another port. `WEB_PORT` in the same file shows which port it selected.

The other web server must also report each visitor's address. YATO counts logins and checks IP restrictions per visitor, and it reads the address from the `X-Forwarded-For` header. It accepts that header only from a web server that it trusts. With the default loopback bind, YATO trusts a web server on the same machine. For any other web server, the installer sets `TRUSTED_PROXIES` to the address that you gave. In a manual installation, set the variable by hand.

If the variable is necessary but not set, every visitor looks like the other web server. Then login limits and IP restrictions do not work correctly for anyone. Nobody can sign in either, because YATO does not accept that visitors use HTTPS.

```dotenv
# .env.production — set TRUSTED_PROXIES when the proxy is not believed
# by default: elsewhere than the Docker host, or the host with a wider
# WEB_BIND. Caddy on the host with the default WEB_BIND needs nothing.
TRUSTED_PROXIES=10.0.0.5
```

The installer and `yato status` try the sign-in form through the other web server. If YATO refuses the form, there are two possible causes. A header is missing, or the other web server connects from a different address than the one that you gave. The installer and `yato status` both say what to do.

## Creating the owner account

- You learn which account owns the site.
- You learn that each account selects the interface language and the palette.
- You learn what the admin page offers: users, judge machines and site settings.
- You learn where the IP-restriction switch is.

### Registering the first account

The first account of a site becomes its owner. The installer makes that account from your answers, so sign in with it. Without the installer, or if you gave it no owner, open `https://yato.example.net/register` immediately after the start. Create the account before anyone else does. The owner is an administrator who can manage users, contests, judge machines and the site itself. Later registrations follow the rules that you set afterward.

### Choosing the language and the palette

The site is available in English and 正體中文. Every account starts with Automatic, which follows the browser's language, with English as the fallback. Users can select one of the two languages in their settings (`/settings`). The palette is Automatic, light or dark. The Automatic palette follows the computer's own setting.

After a login, the site shows the account's language, even on a computer that another account used. After a logout, the computer uses the browser's language again. This is important on a shared lab machine.

### Touring the admin page

The admin page manages users, judge machines and site settings. `/admin` lists every account with its level and imports accounts in bulk. It also shows the judge machine that came with the deployment, already online. The site settings are rows on that page. [Adding students](#adding-students) uses one of them, the IP-restriction switch.

## Writing the first problem

- You learn the parts of a problem: statement, limits, testdata and attachments.
- You learn to write the statement in Markdown with TeX math, or to show a PDF instead.
- You learn how YATO averages a problem's score or splits it into subtasks.
- You learn the testdata zip format and how an upload merges into the problem.
- You learn to preview a testcase's input and expected output.
- You learn to export a problem as a package, and to import one from a file.

### Writing the statement

The statement is Markdown with TeX math. Write it in the statement field of the problem editor. The problem page renders the Markdown, including code blocks with syntax highlighting. It renders TeX such as `$a + b$` as real mathematics. YATO strips raw HTML, so a statement cannot inject scripts into the page. Relative links and images refer to the problem's attachments.

A statement can also be a PDF. Upload the file as an attachment and select it as the statement. The problem page then draws the pages of the PDF itself instead of the Markdown. A link below the pages opens the file. This link stays even when the renderer cannot load.

You can select only the problem's own PDF attachments. If you delete the attachment, the statement is Markdown again.

### Setting the limits

The limits decide every verdict that the problem gives. They apply to every submission on each testcase. The defaults are 1000 ms of CPU time and 256 MiB of memory, and they suit most school problems. A program that exceeds a limit gets the matching verdict, TLE or MLE, on that testcase. Increase the limits only when the intent of the problem requires it.

```text
# Defaults you can keep for a first problem:
#   time limit    1000 ms
#   memory limit  262144 KB (256 MiB)
#   output        compared exactly, spaces and line breaks included
```

Output comparison has two levels. By default, the judge compares the output strictly, and every space and line break counts. If you disable strict comparison, trailing spaces and trailing blank lines do not count. When the words match but the layout differs, the verdict is Presentation Error (PE), not Wrong Answer.

### Scoring a problem

A problem's score is the average over its testcases, or the sum of its subtasks. Subtask scoring needs at least one subtask.

Each subtask has a number of points and selects its testcases by name, where `*` matches any sequence of characters. A subtask earns its points times the weakest result of its testcases. Thus one failed testcase costs the subtask its points. Testcases outside every subtask earn nothing.

### Interactive problems

An interactive problem has no expected output to compare with. Its checker is an interactor, a program that talks to the student's program through its standard streams. To mark a problem as interactive, you must supply the interactor's source. YATO offers such a submission only to a judge machine that says that it can run interactors. [Writing an interactive problem](diving-deeper/interactive-problems.md) describes the interactor's streams and has a complete example.

### Uploading testdata

A zip file of input and answer pairs becomes the testcases. For each testcase, add `<name>.in` for the input, and `<name>.ans` or `<name>.out` for the expected output. YATO ignores unpaired files and flattens directories. It sorts the names in the order that people expect, so `2` runs before `10`.

An upload merges into the problem. A testcase with a known name replaces the old one, and the other testcases stay. The unpacked archive can be at most four times as large as the upload limit. Thus a malicious zip file cannot fill the disk.

```text
testdata.zip
├── sample.in      one line: 1 2
├── sample.ans     one line: 3
├── 1.in
├── 1.ans
├── 2.in
└── 2.ans
```

Preview shows the start of each testcase file. The editor lists every testcase with the first 64 KiB of its input and expected output. Binary files show nothing, and you can download them whole. Open a preview to find a malformed zip file before the students do.

### Opening the problem

To create a problem, click **New problem** in the header of the Problems page. A dialog asks for the title. A new problem refuses submissions until you open it. Students see the statement when its access level allows this. The submit button stays disabled until you open submissions on the edit page, which is the **Edit** tab of the problem page. Two access levels control the rest: who may read the statement, and who may read the submitted code.

Attachments are files that the statement can link to. Upload figures and supplementary data on the edit page. Link to them from the statement with a relative path. The browser shows images, PDFs and text files. It downloads all other files, so an upload can never run a script on your site.

### Moving a problem between sites

You can export every problem as a package, which is a zip file of the whole problem, and import it again. Whoever may edit the problem may export it, and the download is `problem-<id>.zip`.

An import replaces everything in an existing problem with the package. If you select no problem, the import creates a new problem that you own. Only an administrator can create a problem. The import page is at `/problems/import`.

## Adding students

- You learn the two ways that students join: open registration or bulk import.
- You learn the line format of the import file.
- You learn what an allowed network does to an account.

### Choosing how students join

Open registration admits anyone who reaches the site. `/register` is public and has a rate limit per address. It suits a lab where every student creates their own account.

Bulk import creates accounts that you control. You select the usernames and the passwords. An import creates all of its accounts or none of them, and it accepts up to 300 accounts at a time.

```text
# Admin page → bulk import. One account per line:
#
#     username, e-mail, password, allowed IP
#
# Lines starting with # and a header row are skipped. The allowed IP part
# is optional and may hold several space-separated addresses or networks.

alice, alice@school.edu, lab-pass-1, 192.168.222.0/24
bob, bob@school.edu, lab-pass-2, 192.168.222.35
carol, carol@school.edu, open-pass
```

### Tying accounts to lab machines

Allowed networks restrict an account to the lab's machines. They are the addresses and networks from which the account can be used. The last field of the import file lists them, and so does the user's page on the admin panel. An account can have up to eight, written as addresses or as networks such as `192.168.222.0/24`.

The IP-restriction switch in the site settings enables the rule. While the rule is on, such an account cannot log in from anywhere else. A session from anywhere else counts as logged out. The rule never applies to administrators, or to accounts without allowed networks.

```text
# With the IP-restriction switch on (admin page → site settings), an
# account with allowed networks can only be used from them:
#
#   alice  →  any machine in 192.168.222.0/24
#   bob    →  the machine 192.168.222.35
#   carol  →  anywhere (no allowed networks)
```

The first allowed network also selects a problem variant. Its last part is the account's host number, and contests use this number to distribute variants. If a slot lists two problems, even host numbers get the first problem and odd host numbers get the second. Thus neighbors at adjacent seats solve different problems. [Limiting accounts to lab machines](diving-deeper/lab-restriction.md) describes the details.

## Creating a contest

- You learn the contest form's fields: schedule, style and registration.
- You learn to list problems as slots, one per line.
- You learn what a slot with two problems does.
- You learn the language restriction, the submission cooldown, the freeze and the penalty.

### Choosing the schedule and style

The contest runs between its start time and its end time. The form reads both in the site's timezone, which is `SITE_TIMEZONE` in `.env.production`. It suggests the next full hour one day ahead as the start, and a length of five hours. YATO uses the two times to show a contest as preparing, running or ended. Open pages reload themselves when the contest starts or ends.

ICPC and IOI rank their scoreboards differently. ICPC counts the solved problems. If participants solved the same number, the penalty decides. The penalty is the minutes that each solution took, plus a set number of minutes for each earlier wrong attempt. IOI adds the partial scores, so a correct but incomplete solution still counts.

Select the style when you create the contest. The scoreboard ranks by the rules of that style.

### Choosing who may enter

The registration type decides how students join:

- Open admits any logged-in user immediately.
- Permit required holds each join until you approve it.
- Password admits anyone who knows the contest password.
- Closed lets only administrators add participants.

A class exam usually needs password or permit required.

```text
# Registration types:
#   open             any logged-in user joins at once
#   permit required  an administrator approves each join
#   password         the password admits the participant
#   closed           only administrators add participants
```

### Listing the problems

Each line of the problems box lists one problem. A line has a slot name, a problem id and an optional state. For example, `pA 12` puts problem 12 in column A. You can add only problems that you may see yourself. If the contest already holds a problem, the problem stays when you save the list again. This is true even for a problem that only its owner may see.

The search box finds problems by title, tag or number. It also suggests similar problems, based on shared tags. The state `readonly` shows the problem's statement but closes submissions. The state `hidden` hides the problem from participants completely.

```text
# The contest form's problems text box, one problem per line as
# `<slot> <problem id> [hidden|readonly]`:

pA 1
pB 2
```

A slot with two problems gives each student one of them. If you list the same slot twice, you make a variant pair. For example, `pA 1` and `pA 2` are two problems in one column. The host number of each participant selects their problem. Thus the scoreboard shows one column while students solve different problems.

```text
# The same slot twice makes a variant pair: each participant gets one
# of them, chosen by the host number of their allowed network.

pA 1
pA 2
```

### Setting the contest's rules

Each contest sets its own submission rules:

- The language list restricts what students may submit. YATO refuses a submission in another language, and the submission never counts.
- The submission cooldown is the number of seconds that a student must wait between submissions that count. If you leave it empty, the site default of 60 applies.
- The freeze hides everything that participants submit in the last `freezeSec` seconds of the contest.
- The penalty adds minutes to each solved problem for each earlier wrong attempt. It applies to ICPC only.

**Allow the C++ reference** lets participants read an offline copy of cppreference.com while the contest runs. They open the copy from the last tab of the contest bar. The option is off by default, and it is for exams on a network without the internet. Outside such a contest, only administrators can open the copy.

## Running the contest

- You learn how a student registers and submits.
- You learn to watch live while the judge runs a submission.
- You learn what the verdict codes mean.

### Submitting a solution

Students submit their code from the problem page. They select a language (C++, C, Java or Python), and then one of its variants:

- C++: C++17 and C++23, with GCC or Clang
- C: GCC or Clang
- Java: OpenJDK 21 or 25
- Python: CPython or PyPy3

A language with only one allowed variant shows no variant menu. The About page shows the compile flags of each variant. A Java solution must have a class called `Main` and no `package` line. Anything else is a compile error that says so.

Then the students write or paste code in the editor. It is a full code editor with syntax highlighting. Without JavaScript, it is a plain textarea. During a contest, the submission cooldown applies.

The footer links to the **About** page. This page shows the site's introduction, its maintainers, and one card per judge machine. A card says if the machine is online, or when the site last heard from it. The card also lists the machine's languages and variants with their toolchain versions, such as GCC 14.2.0. Open a variant to see the command that compiles it.

Students and organizers can check there what a submission will run on. The page follows each machine's latest report. Maintainer names link to their personal websites, and affiliations link to their own websites, when the site has these links.

Administrators edit the introduction in English and Traditional Chinese from **About introduction** on the admin page. The editor accepts Markdown. Each language appears independently on the About page.

```c
/* What a student submits, in C: */
#include <stdio.h>

int main(void) {
    int a, b;
    if (scanf("%d %d", &a, &b) != 2) return 1;
    printf("%d\n", a + b);
    return 0;
}
```

### Watching the verdict arrive

After a student submits, the submission page opens, and the verdict arrives while the page is open. The verdict starts as Q, which means in queue. It changes to JUDGING while a judge runs the testcases. Each finished testcase appears as soon as the judge completes it. Then the final verdict, Accepted or another one, replaces them. If the live stream stops, the page refreshes itself instead.

```text
https://yato.example.net/problems/1     # pick the language, paste, submit
https://yato.example.net/submissions/1  # the verdict arrives live:
                                        # Q → JUDGING → AC
```

### What happens behind a submission

The API gives the submission to a judge machine:

1. The API puts the submission in a queue.
2. A judge machine takes it with its next poll. The API holds each poll open while there is no work.
3. The judge compiles the code and runs it against every testcase in a sandbox. The sandbox allows no network and only the system calls that a solution needs.
4. The judge reports each result.
5. The API turns the results into the verdict and the score.

[Following a submission to its verdict](diving-deeper/judging-pipeline.md) and [Keeping untrusted code inside its box](diving-deeper/sandbox.md) describe each step.

## Reading the scoreboard

- You learn to read an ICPC or IOI scoreboard.
- You learn what the freeze hides and when it ends.
- You learn to export the scoreboard as CSV.
- You learn to manage participants while the contest runs.

### Watching the ranking

Every contest page has a contest bar. The bar shows the time left and tabs for the problems, the Scoreboard and My submissions. It also has a tab for the C++ reference when the contest allows it.

The scoreboard has one row per participant and one column per slot. It refreshes itself every 20 seconds while the contest runs. Each cell shows the attempts and the best score. A mark shows the first participant who solved a column. The contest's style decides the rank: solved problems and penalty for ICPC, total score for IOI.

```text
https://yato.example.net/contests/1/scoreboard
```

### Freezing the board

The freeze hides results from the last part of the contest. With the default freeze of one hour, only the authors and the administrators see the submissions of the last hour. Thus the scoreboard near the end shows the work of the session, not a last-minute rush. After the contest ends, those results stay hidden until you set the freeze to zero on the contest's edit page.

### Exporting and managing

The CSV export gives the same scoreboard as a file. The download at `/contests/<id>/scoreboard.csv` shows the scoreboard exactly as its viewer sees it, freeze included. The export makes spreadsheet formulas in names harmless. The file has a byte-order mark, so Excel reads it as UTF-8.

```text
https://yato.example.net/contests/1/scoreboard.csv
```

Administrators can manage participants during the contest. The contest's edit page lists every participant with their state and a note field. You can:

- approve pending registrations
- admit students by username
- hide a participant from the scoreboard while they still compete
- reject a participant

Use the notes to record the reason.
