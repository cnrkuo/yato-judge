# cnrkuo/yato-judge

[![ci status](https://img.shields.io/github/actions/workflow/status/cnrkuo/yato-judge/ci.yaml)](https://github.com/cnrkuo/yato-judge/actions/workflows/ci.yaml)
[![release](https://img.shields.io/github/v/release/cnrkuo/yato-judge)](https://github.com/cnrkuo/yato-judge/releases/)
[![license](https://shields.io/badge/license-Apache%202.0-blue)](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE)
[![codecov](https://codecov.io/gh/cnrkuo/yato-judge/branch/master/graph/badge.svg)](https://codecov.io/gh/cnrkuo/yato-judge)

English | [正體中文](README.zh-TW.md)

**YATO Judge** stands for **Y**et **A**nother **T**rashy **O**nline **Judge**. It is an open-source online judge for school computer labs, and it supports multiple programming languages. It is a full-stack TypeScript application ([React Router](https://reactrouter.com/) + [NestJS](https://nestjs.com/) + [oRPC](https://orpc.dev/)). A [Go](https://go.dev/) judge daemon runs every submission in an [nsjail](https://github.com/google/nsjail) sandbox.

## Demo

A live demo site runs at <https://yato.cnrkuo.cc>, on a 4C4G VPS in Los Angeles with Ubuntu 24.04. These screenshots give a quick preview:

![Problem page (statement, dark)](https://upload.cc/i1/2026/12/15/1uSOHI.png)
![Problem page (code editor, dark)](https://upload.cc/i1/2026/12/15/3VicH9.png)
![Submission result page (dark)](https://upload.cc/i1/2026/12/15/cjvEkS.png)
![Submissions page (dark)](https://upload.cc/i1/2026/12/15/BEs8S6.png)
![Problem page (statement, light)](https://upload.cc/i1/2026/12/15/j87MSF.png)
![Problem page (code editor, light)](https://upload.cc/i1/2026/12/15/b0u7fB.png)
![Submission result page (light)](https://upload.cc/i1/2026/12/15/9yfnBq.png)
![Submissions page (light)](https://upload.cc/i1/2026/12/15/WcFvGi.png)

## Deployment

One command installs YATO on an x86_64 server with Ubuntu 22.04, 24.04 or 26.04, or Debian 12 or 13:

```sh
curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
```

If the server does not have `curl`, use `wget -qO-` in place of `curl -fsSL`. If the server does not have `sudo`, first become root with `su -`.

The installer checks the server. It asks for the name of the site, who will use the site, and your owner account. Then it shows every answer on one screen. The installer changes nothing before you press Enter on that screen.

After you press Enter, the installer does these steps:

1. It installs Docker, if the server does not have it.
2. It applies the [Ubuntu 24.04 kernel setting](docs/getting-started.md#ubuntu-2404-needs-one-kernel-setting-first).
3. It unpacks YATO into `/opt/yato`.
4. It configures HTTPS.
5. It opens the site to check that the site works.

[Starting YATO on a server](docs/getting-started.md#starting-yato-on-a-server) describes the full installation. If only the school network reaches the site, the site usually makes its own certificate. The [lab computers](docs/getting-started.md#lab-computers) must trust that certificate once.

Later, run `yato status` on the server to see if everything works. To upgrade YATO or to change your answers, run the install command again. See [Operating the instance](docs/diving-deeper/operating.md).

You can give every answer with a flag or a variable. The `--yes` flag takes the defaults for the other answers. Thus [unattended installations](docs/getting-started.md#installing-without-questions) are also possible.

YATO should behave correctly in any Docker-compatible x86_64 environment, but we recommend **Debian 13** or **Ubuntu LTS**. We run our tests and our own instances mainly on those platforms.

### From a release bundle

The published images support `linux/amd64` only. To run a release by hand instead, do these steps:

1. Download `yato-vX.Y.Z.tar.gz` from the [Releases page](https://github.com/cnrkuo/yato-judge/releases).
2. [Run the script from the bundle](docs/getting-started.md#running-a-downloaded-bundle-by-hand).

If a command names `compose.prod.yaml` or `.env.production`, run the command inside `yato/`.

Before you upgrade, back up the database, because migrations run at start-up. [Operating the instance](docs/diving-deeper/operating.md#design-decisions) describes the upgrade and the other items to back up.

## Reverse Proxy

You **must** serve the website through a TLS reverse proxy. The installer configures Caddy as this proxy.

[Serving the site through TLS](docs/getting-started.md#serving-the-site-through-tls) has examples for nginx and Caddy. It also explains when to set `TRUSTED_PROXIES`. This variable controls `X-Forwarded-Proto` as well as `X-Forwarded-For`. If your site needs the variable and you do not set it, the site refuses forms.

If the proxy runs on the Docker host but `WEB_BIND` is wider than loopback, you can set `TRUSTED_PROXIES` to `gateway`:

- **Do not** do this on rootless Docker or Docker Desktop. Direct visitors can appear to come from the gateway there, and they could claim any address. Keep `WEB_BIND` on loopback instead.
- `gateway` means the IPv4 gateway only. If the proxy reaches the web container over IPv6, list the address that the proxy connects from. Docker Compose does not enable IPv6 by default.

A rate-limited attempt gets HTTP 429 (Too Many Requests) and a message that says how many minutes to wait. To clear the counts, see [Troubleshooting a stuck site](docs/diving-deeper/operating.md#troubleshooting-a-stuck-site).

## Releasing

Push a version tag, and the workflow does the rest. See [Releasing a version](docs/diving-deeper/operating.md#releasing-a-version).

GitHub creates the three packages `ghcr.io/cnrkuo/yato-judge/{api,web,judge}` as private packages. After the first release, make them public by hand in their settings.

## Credits

&copy; 2026 Conor Kuo et al. Licensed under [Apache 2.0](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE).  
Built with love for the open-source community, with help from [Claude Code](https://claude.com/product/claude-code).

Special thanks to [Sky Online Judge](https://github.com/TFcis/SkyOnlinejudge) for architectural inspiration.

The C++ reference is an offline copy of [cppreference.com](https://en.cppreference.com/), &copy; cppreference.com and its contributors, packaged by [PeterFeicht/cppreference-doc](https://github.com/PeterFeicht/cppreference-doc) and licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) and the [GFDL](https://www.gnu.org/licenses/fdl.html).
