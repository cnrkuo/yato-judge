# Design: the interactive installer

Approved in conversation on 2026-12-10. It replaces the design of plan 2 (`plans/2-install-script.md`), which will be rewritten from this file.

## Intent

A school's IT person or teacher should go from a fresh Ubuntu or Debian server to a working YATO site with HTTPS by answering a few questions. That includes the parts that go wrong in practice: DNS records, certificates, the school network, and domains whose CAA records only allow one certificate authority (common under `.edu.tw`).

```
curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
```

## Goals

- **One command, interactive by default.**
  - Prompts read from the terminal (`/dev/tty`), since the script itself arrives on standard input.
  - Every question also has a flag, so unattended installs work. With no terminal, a missing answer is an error that names its flag.
- **It checks the system:** Ubuntu 22.04, 24.04 or 26.04, or Debian 12 or 13, on x86_64. Anything else is refused, with that list in the message.
- **It offers to install Docker** from Docker's apt repository: keyring `/etc/apt/keyrings/docker.asc`; packages `docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin`.
- **On Ubuntu 24.04 and later,** it applies the kernel setting from `docs/getting-started.md`.
- **It asks:**
  1. **Site name.** The default is `YATO Judge`. Any UTF-8 text, Chinese included. It's stored as `SITE_NAME`.
  2. **Who opens the site:** `internet` (a domain, reached from anywhere), `lan` (inside the school network only) or `both` (one name everywhere, see below).
  3. **Domain.** Required for `internet` and `both`. For `lan`, either a name on the school's DNS or the server's LAN address (detected and offered as the default).
  4. **TLS**, one of:
     - **`auto`:** ACME, with Let's Encrypt or another ACME authority given by directory URL and External Account Binding key ID and HMAC (DigiCert, Sectigo…). Offered for `internet` and `both`.
     - **`files`:** a certificate chain and key that something else keeps current (certbot or acme.sh with a DNS plugin, the school's IT, a wildcard the school owns). Offered whenever there's a domain.
     - **`proxy`:** another proxy terminates TLS. The installer asks for its address, which becomes `TRUSTED_PROXIES`.
     - **`internal`:** Caddy's own certificate authority. Offered for every `lan` install, with or without a name on the school's DNS.
- **The CAA check.** Before `auto` with Let's Encrypt, it reads the domain's CAA records through a public DNS-over-HTTPS resolver, walking up the labels to the top-level domain. If the nearest CAA set doesn't allow `letsencrypt.org`, it says which authorities are allowed and where the record is, then offers `auto` with another authority, or `files`.
- **DNS instructions:**
  - **`internet` and `both`:**
    - it prints the public record (`A`, plus `AAAA` when the server has public IPv6), pointing at the public address (detected through a "what's my IP" service and editable);
    - it waits until a public resolver answers with that address, or until you skip;
    - when the public address isn't on any of the server's interfaces, it explains that ports 80 and 443 must be forwarded to the LAN address.
  - **`both` and `lan` with a name:**
    - it prints the record for the school's DNS server, pointing the same name at the LAN address;
    - it prints a command to run on one lab machine (`nslookup <name>`), whose answer must be the LAN address. Otherwise students reach the site through the router, and IP restriction sees the router instead of them.
- **It starts YATO** with the bundle's `docker/prod.sh`, the Caddy service enabled unless TLS is `proxy`, and ports 80/443 opened in `ufw` if `ufw` is active.
- **Last screen:**
  - the address;
  - "Register first; the first account becomes the site owner";
  - the lab-machine check;
  - for `internal`, how to install the authority's certificate: served at `http://<name>/yato-ca.crt`, with steps for Windows (including Group Policy for a whole lab), macOS and Linux;
  - where the settings live.
- **Re-running edits only the installer's own keys** in `.env.production` (`SITE_NAME` and `YATO_ACCESS`, `YATO_DOMAIN`, `YATO_TLS` and the other `YATO_*` answers). It never touches the secrets `docker/prod.sh` generated.
- **Running it again upgrades** to the newest release. It shows the earlier answers (kept in `.env.production`) and offers to change them, with a reminder to back up the database first.

## Non-goals

- **Plain HTTP.** Every mode serves HTTPS, so login cookies stay secure (`COOKIE_SECURE=true`).
- **DNS challenges inside Caddy.** That needs a custom Caddy build per DNS provider. The `files` mode covers DNS challenges through certbot or acme.sh.
- **Editing DNS** at any provider or school server. The installer prints records and checks them; it never changes them.
- **Architectures other than x86_64,** since the images are `linux/amd64`.
- **Creating the owner account.** Registration already makes the first account the owner.

## Anti-goals

- A half-downloaded script that runs part of itself. The whole script is a function, called on its last line.
- Secrets on the command line. The EAB HMAC is read from a prompt or the `YATO_EAB_HMAC` environment variable, never a flag, and is stored only in `.env.production` (mode 0600).
- Touching the install directory before the bundle is downloaded and its checks pass.

## Approaches considered

- **A POSIX `sh` script with numbered prompts (chosen).** It runs over any SSH terminal, and it's tested like `docker/release.test.sh`, with fake commands on `PATH`.
- **Full-screen menus (whiptail).** Nicer to look at, but a dependency, and harder to test.
- **A downloaded Go program with a terminal UI.** The best user experience, but a second build and release pipeline for an installer.

## Decisions on the how

- **Caddy is a service in `compose.prod.yaml`,** behind a Compose profile (`caddy`) that the installer enables.
  - It uses `network_mode: host`, so it binds ports 80/443 itself, sees visitors' real addresses, and reaches the site at `127.0.0.1:${WEB_PORT}`. The site already trusts proxies on loopback while it's published there, so `TRUSTED_PROXIES` stays unset.
  - Certificates and the internal authority live in a `caddy_data` volume.
  - The installer generates `caddy/Caddyfile` in the install directory.
- **`auto` with another authority** uses Caddy's `acme_ca` and `acme_eab`. The HMAC reaches Caddy as an environment placeholder (`{env.YATO_EAB_HMAC}`).
- **`files`:**
  - The directory holding the files is mounted read-only. Paths are resolved first, because certbot's `live/` files are links into `archive/`: for certbot, mount `/etc/letsencrypt`.
  - A systemd path unit (`yato-tls-reload.path`) watches both files, and its service runs `caddy reload` in the container. Any renewal tool works without hooks.
- **Privileges:** privileged commands run through `sudo` when the user isn't root, as Docker's own install script does. Prompts and `sudo`'s password prompt both use the terminal.
- **Release:** `release.sh bundle` stamps the version into the script (`version=@VERSION@`), and `publish` uploads `install.sh` next to the bundle. The release workflow's smoke test runs the installer unattended, with `--bundle`, `--access lan`, `--domain` set to the runner's address, and `--tls internal`.
- **Test hooks are environment variables:**
  - `YATO_OS_RELEASE`;
  - `YATO_SYSCTL_DIR`;
  - `YATO_RELEASES`;
  - `YATO_DOH`, the DNS-over-HTTPS endpoint (default `https://cloudflare-dns.com/dns-query`);
  - `YATO_MYIP`, the "what's my IP" endpoint (default `https://api.ipify.org`).

## Left to the builder

- Prompt wording, as long as each prompt shows its default in brackets and its flag in the help text.
- The exact Caddyfile for each mode. A test renders each mode's Caddyfile and checks it with `caddy validate` in the Caddy image.
- How long the DNS wait polls: a sensible interval, with skip always available.
