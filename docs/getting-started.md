# Getting started with YATO Judge

This tutorial follows one contest from an empty server to a finished scoreboard. The installer brings the server to a running site; a domain name is needed only for an internet-facing install. Commands run on the server. Pages open in your browser.

## Starting YATO on a server

- You learn one command that installs YATO and asks how the site should run.
- You learn what each question means and how to answer it without a terminal.
- You learn how to run a downloaded bundle by hand instead.
- You learn where the secrets and the installer's answers live.

### Running the installer

The installer takes a fresh Ubuntu 22.04, 24.04 or 26.04, or Debian 12 or 13, x86_64 server to a running site. Run it over SSH:

```sh
curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
```

It checks the system, installs Docker when it is missing (from Docker's apt repository), applies the kernel setting Ubuntu 24.04 needs, downloads the newest release bundle and unpacks it into `/opt/yato`. Then it asks four questions:

1. **Site name** — the name shown across the site. The default is `YATO Judge`; any UTF-8 text works.
2. **Who reaches the site** — `internet` for a public domain, `lan` for the school network only, or `both` for one name everywhere.
3. **Domain** — the name in DNS. For `lan`, the detected LAN address is offered as the default, and taking it means the site has no name.
4. **HTTPS** — `auto` for a certificate from Let's Encrypt or another ACME authority, `files` for a certificate pair something else keeps current, `proxy` when another proxy terminates TLS, or `internal` for Caddy's own authority (a `lan` install).

For a domain behind a public address it prints the `A` (and `AAAA`) records and waits until a public resolver answers with the server's address; press Enter to skip, or re-run with `--yes`. When the public address is not on the machine, it explains the router's port forwarding to the LAN address. It also prints the record for the school's DNS and a `nslookup` check to run on one lab machine.

The installer starts the stack, with Caddy in front for HTTPS unless you chose `proxy`, and opens ports 80 and 443 when `ufw` is active. Every question has a flag (`--site-name`, `--access`, `--domain`, `--tls`, …; `sh install.sh --help` lists them), `--bundle` points the installer at a bundle you already downloaded, `--dir` chooses the directory to install into, and `--yes` takes the defaults, so unattended installs never need a terminal.

### Ubuntu 24.04 needs one kernel setting first

Ubuntu 24.04 needs one kernel setting for the judge's sandbox. The judge runs every submission inside an isolated box built from Linux user namespaces. AppArmor on Ubuntu 24.04 and later blocks unprivileged ones by default, and the judge refuses to start without them. The installer applies the setting itself; a manual install runs these commands once, for the whole machine.

```sh
# Ubuntu 24.04 or later only: the judge's sandboxes need unprivileged
# user namespaces, which AppArmor otherwise blocks.
echo 'kernel.apparmor_restrict_unprivileged_userns = 0' | sudo tee /etc/sysctl.d/99-yato.conf
sudo sysctl --system
```

### Running a downloaded bundle by hand

The script brings up the whole site on one machine. Five services come up together: `web` shows the pages, `api` handles every request, PostgreSQL stores problems and submissions, RabbitMQ carries work between them, and `judge` runs student code. Caddy is a sixth when it serves HTTPS, and the check below lists it with the rest. The first run takes a few minutes while Docker downloads the images.

From a published release, download `yato-vX.Y.Z.tar.gz` from the [Releases page](https://github.com/cnrkuo/yato-judge/releases) and run its script. The installer normally does this for you.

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

### Keeping the secrets file

The script writes every secret into one file on the first run; the installer runs it before it asks anything, so the file is in place from the start. `docker/prod.sh --env-only` does the same and stops without starting the stack. `.env.production` holds the database and queue passwords, the session secret, the proxy secret and the judge's token, generated from random bytes and written with owner-only permissions. In an installer install it is `/opt/yato/yato/.env.production` and also holds the installer's answers, such as `SITE_NAME`, the `YATO_*` keys and Caddy's settings. An upgrade reuses the file, so keep a copy beside your database backups. `docker/prod.sh` refuses to write new secrets over a database that already exists, so a lost file forces a fresh start with an empty database.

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

### Checking that it runs

One command lists the services and their state. Wait until each shows `healthy`. The judge tests its own sandbox at startup and exits when the test fails, so check `docker compose -f compose.prod.yaml --env-file .env.production logs judge` when the judge keeps restarting. A healthy judge prints its languages and its sandbox type in the first log lines.

```sh
# The stack: web, api, judge, postgres, rabbitmq, and caddy with HTTPS.
# In an installer install, run this inside /opt/yato/yato.
docker compose -f compose.prod.yaml --env-file .env.production ps
```

## Serving the site through TLS

- You learn why the site must run behind a TLS reverse proxy.
- You learn how the installer serves HTTPS, and when to run another proxy instead.
- You learn what the proxy has to forward for IP restriction and login limits.
- You learn when to set `TRUSTED_PROXIES`.

### Why the site needs a proxy

Visitors must reach the site over HTTPS. Students log in with passwords and keep a session cookie, and neither should ever travel in the clear. YATO serves plain HTTP to the web server on `127.0.0.1:3000` and leaves encryption to the proxy in front. The generated `.env.production` already sets `COOKIE_SECURE=true`, which marks the session cookie HTTPS-only.

The installer's Caddy service does this for you in `auto`, `files` and `internal` mode: it runs on the host's network, binds ports 80 and 443, and forwards to `127.0.0.1:3000`. It belongs to the `caddy` compose profile, which the installer switches on in `.env.production` with `COMPOSE_PROFILES=caddy`; without that the service stays stopped. Choose `proxy` when an existing proxy terminates TLS; the installer then publishes the web port and names that proxy in `TRUSTED_PROXIES`.

### Pointing a domain at the site

Caddy forwards your domain to the web server. It fetches a certificate for the domain and renews it by itself, so the block below is the whole configuration for a manual install. The installer writes an equivalent Caddyfile into `/opt/yato/yato/caddy/Caddyfile`, with that mode's options; `files` adds the certificate paths and `internal` adds Caddy's own authority. `max_size 256MB` lets large testdata archives through.

```caddyfile
# /etc/caddy/Caddyfile
yato.example.net {
    encode zstd gzip

    request_body {
        max_size 256MB
    }

    reverse_proxy 127.0.0.1:3000
}
```

The proxy must forward each visitor's address. YATO counts logins and checks IP restrictions per visitor, reading the address from the `X-Forwarded-For` header your proxy adds. It believes that header only from proxies it trusts. Caddy on the Docker host with the default loopback bind is trusted out of the box. If your proxy runs elsewhere, or you widened `WEB_BIND`, set `TRUSTED_PROXIES` to its address or network. Left unset in that case, every visitor looks like the proxy, and login limits and IP restrictions misbehave for everyone.

```dotenv
# .env.production — set TRUSTED_PROXIES when the proxy is not believed
# by default: elsewhere than the Docker host, or the host with a wider
# WEB_BIND. Caddy on the host with the default WEB_BIND needs nothing.
TRUSTED_PROXIES=10.0.0.5
```

## Creating the owner account

- You learn that the first registered account becomes the site owner.
- You learn that each account picks the interface language and the palette.
- You learn what the admin page offers: users, judge machines, site settings.
- You learn where the IP-restriction switch lives.

### Registering the first account

The first account registered becomes the site owner. Open `https://yato.example.net/register` and create it. The owner is an administrator who can manage users, contests, judge machines and the site itself. Later registrations follow the rules you set afterward.

### Choosing the language and the palette

The site is offered in English and 正體中文. Every account starts on Automatic, which follows the browser's own language and falls back to English, and picks either language in its settings (`/settings`). The palette is Automatic, light or dark; Automatic follows the computer's own setting.

Logging in shows the account's language even on a computer another account used, and logging out hands the computer back to the browser's own language — which matters on a shared lab machine.

### Touring the admin page

The admin page manages users, judge machines and site settings. `/admin` lists every account with its level, imports accounts in bulk, and shows the judge machine that came with the deployment, already online. Site settings are rows on that page: the IP-restriction switch you will meet in [Adding students](#adding-students).

## Writing the first problem

- You learn the parts of a problem: statement, limits, testdata, attachments.
- You learn to write the statement in Markdown with TeX math, or to show a PDF instead.
- You learn how a problem's score is averaged or split into subtasks.
- You learn the testdata zip format and how an upload merges into the problem.
- You learn to preview a testcase's input and expected output.
- You learn to export a problem as a package, and to import one from a file.

### Writing the statement

The statement is Markdown with TeX math. Write it in the problem editor's statement field. Markdown renders on the problem page, including code blocks, which get syntax highlighting, and TeX like `$a + b$`, which renders as real mathematics. Raw HTML is stripped, so a statement cannot inject scripts into the page. Relative links and images resolve to the problem's attachments.

A statement can also be a PDF. Upload the file as an attachment and choose it as the statement; the problem page then draws the PDF's pages itself instead of the Markdown, with a link to open the file below it that stays even when the renderer cannot load. Only the problem's own PDF attachments can be chosen, and deleting the attachment leaves the statement as Markdown again.

### Setting the limits

The limits decide every verdict the problem gives. Every submission runs against them on each testcase. The defaults, 1000 ms of CPU time and 256 MiB of memory, suit most school problems. A program that exceeds either earns the matching verdict, TLE or MLE, on that testcase. Raise them only when the problem's intent requires it.

```text
# Defaults you can keep for a first problem:
#   time limit    1000 ms
#   memory limit  262144 KB (256 MiB)
#   output        compared exactly, spaces and line breaks included
```

Output comparison comes in two strictness levels. By default the judge compares your output with the expected answer byte for byte, spaces and line breaks included. Turn strict comparison off and trailing spaces and blank lines stop counting. When the words match but the layout differs, the verdict is Presentation Error (PE) rather than Wrong Answer.

### Scoring a problem

A problem's score is the average over its testcases, or the sum of its subtasks. Subtask scoring lists each subtask with the points it is worth and the testcases it selects by name, where `*` stands for any run of characters. A subtask earns its points times the weakest of its testcases' results, so one failed testcase costs the subtask its points, and testcases outside every subtask earn nothing. Subtask scoring needs at least one subtask.

### Interactive problems

A problem marked interactive has no expected output to compare with: its checker is an interactor, a program that talks to the student's program through its standard streams. Marking a problem interactive needs the interactor's source, and such a submission is offered only to a judge machine that says it can run interactors. [Writing an interactive problem](diving-deeper/interactive-problems.md) covers the interactor's streams and a complete example.

### Uploading testdata

A zip of input and answer pairs becomes the testcases. Zip one file per testcase: `<name>.in` for the input, `<name>.ans` or `<name>.out` for the expected output. Unpaired files are ignored and directories are flattened. Names order the testcases the way people read them, so `2` runs before `10`. An upload merges into the problem: a testcase with a known name is replaced and the others stay. The archive may not unpack to more than four times the upload limit, which keeps a malicious zip from filling the disk.

```text
testdata.zip
├── sample.in      one line: 1 2
├── sample.ans     one line: 3
├── 1.in
├── 1.ans
├── 2.in
└── 2.ans
```

Preview shows the start of each testcase file. The editor lists every testcase with the first 64 KiB of its input and expected output. Binary files show nothing and download whole. Open a preview before students run into a malformed zip of their own.

### Opening the problem

Create a problem with **New problem** in the header of the Problems page; it opens a dialog for the title. A new problem refuses submissions until you open it. Students see the statement when its access level allows, but the submit button stays off until you open submissions on the edit page (the **Edit** tab of the problem page). Two access levels guard the rest: who may read the statement, and who may read the code of accepted submissions.

Attachments are files the statement can link to. Upload figures and supplementary data on the edit page and link to them from the statement with a relative path. Images, PDFs and text files display in the browser. Everything else downloads, so an upload can never run a script on your site.

### Moving a problem between sites

Every problem can be exported as a package, a zip of the whole problem, and imported back. Whoever may edit the problem may export it, and the download is `problem-<id>.zip`. Importing replaces everything of an existing problem with the package, or creates a new problem owned by you when no problem is chosen, and creating one needs an administrator. The import page is at `/problems/import`.

## Adding students

- You learn the two ways students join: open registration, or bulk import.
- You learn the import file's line format.
- You learn what an allowed network does to an account.

### Choosing how students join

Open registration admits anyone who reaches the site. `/register` is public and rate limited per address, which suits a lab where every student creates their own account. Bulk import creates accounts you control: you choose usernames and passwords, and the import is all-or-nothing, up to 300 accounts at a time.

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

Allowed networks restrict an account to the lab's machines. The import file's last field, or a user's page on the admin panel, lists the addresses and networks an account may be used from: up to eight, written as addresses or `192.168.222.0/24` networks. The IP-restriction switch in site settings turns the rule on. With it on, such an account cannot log in from anywhere else, and a session opened elsewhere is treated as logged out. Accounts without allowed networks, and administrators, are never held back.

```text
# With the IP-restriction switch on (admin page → site settings), an
# account with allowed networks can only be used from them:
#
#   alice  →  any machine in 192.168.222.0/24
#   bob    →  the machine 192.168.222.35
#   carol  →  anywhere (no allowed networks)
```

The first allowed network also picks a problem variant. Its last part is the account's host number, and contests use it to deal out variants: a slot listing two problems gives even host numbers the first and odd host numbers the second, so neighbors at adjacent seats solve different problems. [Limiting accounts to lab machines](diving-deeper/lab-restriction.md) covers the mechanics.

## Creating a contest

- You learn the contest form's fields: schedule, style, registration.
- You learn to list problems as slots, one per line.
- You learn what a slot with two problems does.
- You learn the language restriction, the submission cooldown, the freeze and the penalty.

### Choosing the schedule and style

The contest runs between its start and end times. The form reads them in the site's timezone, `SITE_TIMEZONE` in `.env.production`, and starts you at the next full hour one day ahead, five hours long. YATO shows a contest as preparing, running or ended from these two instants, and open pages reload themselves when a boundary passes.

ICPC and IOI rank their scoreboards differently. ICPC counts problems solved and breaks ties by penalty, the minutes each solution took plus a fixed charge per earlier wrong attempt. IOI sums partial scores, so a correct-but-incomplete solution still counts. Pick the style when you create the contest. Its scoreboard ranks by the style's rules.

### Choosing who may enter

The registration type decides how students join. Open admits any logged-in user at once. Permit required holds each join until you approve it. Password admits anyone who knows the contest password. Closed leaves joining to administrators alone. A class exam usually wants password or permit required.

```text
# Registration types:
#   open             any logged-in user joins at once
#   permit required  an administrator approves each join
#   password         the password admits the participant
#   closed           only administrators add participants
```

### Listing the problems

Each line of the problems box lists one problem. A line is a slot name, a problem id and an optional state: `pA 12` puts problem 12 in column A. You can add only problems you may see yourself. A problem the contest already holds stays when the list is saved again, even one only its owner may see. The search box finds problems by title, tag or number and suggests similar problems by shared tags. Marking a problem `readonly` shows its statement but closes submissions. `hidden` keeps participants out of it entirely.

```text
# The contest form's problems text box, one problem per line as
# `<slot> <problem id> [hidden|readonly]`:

pA 1
pB 2
```

A slot with two problems gives each student one. List the same slot twice and you have a variant pair: `pA 1` and `pA 2` are two problems under one column. Each participant gets one of them by their host number, so the scoreboard shows a single column while students solve different problems.

```text
# The same slot twice makes a variant pair: each participant gets one
# of them, chosen by the host number of their allowed network.

pA 1
pA 2
```

### Setting the contest's rules

Each contest sets its own submission rules. The language list restricts what students may submit, and a submission in another language is refused and never counts. The submission cooldown is the seconds a student must wait between submissions that count, or the site default of 60 when left empty. The freeze hides everything submitted in the contest's last `freezeSec` seconds. The penalty adds minutes to each solved problem per earlier wrong attempt, for ICPC only.

**Allow the C++ reference** lets participants read an offline copy of cppreference.com while the contest runs, through the last tab of the contest's bar. It is off by default and meant for exams on a network without the internet. Outside such a contest, only administrators can open the copy.

## Running the contest

- You learn how a student registers and submits.
- You learn to watch a submission get judged live.
- You learn what the verdict codes mean at a glance.

### Submitting a solution

Students submit their code from the problem page. They pick a language (C++, C, Java or Python) and then one of its variants: C++17 and C++23 with GCC or Clang, C with GCC or Clang, Java on OpenJDK 21 or 25, Python on CPython or PyPy3. A language with a single allowed variant shows no variant menu. They then write or paste code in the editor. The compile flags of each variant are on the About page. A Java solution's class is called `Main` and has no `package` line; anything else is a compile error that says so. The editor is a full code editor with syntax highlighting, and it degrades to a plain textarea when JavaScript is unavailable. During a contest the submission cooldown applies.

The **About** page, linked from the footer, shows the site's introduction and its maintainers, plus one card per judge machine. A card says whether the machine is online (or when it was last seen) and lists its languages and variants with their toolchain versions, such as GCC 14.2.0. Opening a variant shows the command that compiles it. Students and organizers can check there what a submission will run on; the page follows each machine's latest report. Maintainer names link to their personal websites, and affiliations to theirs, when provided.

Administrators edit the introduction in English and Traditional Chinese from **About introduction** on the admin page. The editor accepts Markdown, and each language appears independently on the About page.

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

The verdict arrives while the page is open. After submitting, the student lands on the submission page, where the verdict starts as Q, in queue, then turns to JUDGING while a judge works through the testcases. Each finished testcase appears the moment the judge completes it, and the final verdict, Accepted or otherwise, replaces them. If the live stream drops, the page falls back to refreshing itself.

```text
https://yato.example.net/problems/1     # pick the language, paste, submit
https://yato.example.net/submissions/1  # the verdict arrives live:
                                        # Q → JUDGING → AC
```

### What happens behind a submission

The API hands the submission to a judge machine. The API parks it in a queue and a judge machine picks it up on its next poll, which it holds open waiting for work. The judge compiles the code, runs it against every testcase inside a sandbox that allows no network and only the system calls a solution needs, and reports each result. The API turns those results into the verdict and score. [Following a submission to its verdict](diving-deeper/judging-pipeline.md) and [Keeping untrusted code inside its box](diving-deeper/sandbox.md) walk through each step.

## Reading the scoreboard

- You learn to read an ICPC or IOI scoreboard.
- You learn what the freeze hides and when it lifts.
- You learn to export the scoreboard as CSV.
- You learn to manage participants while the contest runs.

### Watching the ranking

Every contest page carries a contest bar with the time left and tabs for the problems, the Scoreboard and My submissions, and for the C++ reference when the contest allows it. The scoreboard refreshes while the contest runs. It lists one row per participant and one column per slot, and refreshes itself every 20 seconds. Each cell shows attempts and the best score reached, and the first participant to solve a column is marked. Rows rank by the contest's style: problems solved and penalty for ICPC, total score for IOI.

```text
https://yato.example.net/contests/1/scoreboard
```

### Freezing the board

The freeze hides results from the contest's last hours. With the default freeze of one hour, the last hour's submissions stay invisible to everyone but their authors and administrators, so the board near the end reflects the session's work rather than a last-minute rush. After the contest ends those results stay hidden until you set the freeze to zero on the contest's edit page.

### Exporting and managing

The CSV export gives the same board as a file. The download at `/contests/<id>/scoreboard.csv` shows the board exactly as its viewer sees it, freeze included. Spreadsheet formulas in names are defused on export, and the file carries a byte-order mark so Excel reads it as UTF-8.

```text
https://yato.example.net/contests/1/scoreboard.csv
```

Administrators can adjust participants during the contest. The contest's edit page lists every participant with their state and a note field. You can approve pending registrations, admit students by username, hide a participant from the board while they still compete, or reject someone. Notes record why.
