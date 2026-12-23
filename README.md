# cnrkuo/yato-judge

[![ci status](https://img.shields.io/github/actions/workflow/status/cnrkuo/yato-judge/ci.yaml)](https://github.com/cnrkuo/yato-judge/actions/workflows/ci.yaml)
[![release](https://img.shields.io/github/v/release/cnrkuo/yato-judge)](https://github.com/cnrkuo/yato-judge/releases/)
[![license](https://shields.io/badge/license-Apache%202.0-blue)](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE)
[![codecov](https://codecov.io/gh/cnrkuo/yato-judge/branch/master/graph/badge.svg)](https://codecov.io/gh/cnrkuo/yato-judge)

English | [正體中文](README.zh-TW.md)

**YATO Judge** stands for **Y**et **A**nother **T**rashy **O**nline **Judge**: an open-source online judge for school computer labs, with support for multiple programming languages. It is a full-stack TypeScript application ([React Router](https://reactrouter.com/) + [NestJS](https://nestjs.com/) + [oRPC](https://orpc.dev/)), and a [Go](https://go.dev/) judge daemon runs every submission in an [nsjail](https://github.com/google/nsjail) sandbox.

## Demo

A live demo site runs at <https://yato.cnrkuo.cc> on a 4C4G VPS in Los Angeles (Ubuntu 24.04). Quick preview:

![Problem page (statement, dark)](https://upload.cc/i1/2026/12/15/1uSOHI.png)
![Problem page (code editor, dark)](https://upload.cc/i1/2026/12/15/3VicH9.png)
![Submission result page (dark)](https://upload.cc/i1/2026/12/15/cjvEkS.png)
![Submissions page (dark)](https://upload.cc/i1/2026/12/15/BEs8S6.png)
![Problem page (statement, light)](https://upload.cc/i1/2026/12/15/j87MSF.png)
![Problem page (code editor, light)](https://upload.cc/i1/2026/12/15/b0u7fB.png)
![Submission result page (light)](https://upload.cc/i1/2026/12/15/9yfnBq.png)
![Submissions page (light)](https://upload.cc/i1/2026/12/15/WcFvGi.png)

## Deployment

On Ubuntu 22.04, 24.04 or 26.04, or Debian 12 or 13, on x86_64, one command installs YATO and asks for the site name, who reaches the site, and how HTTPS works:

```sh
curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
```

The installer installs Docker if needed, applies the [Ubuntu 24.04 kernel setting](docs/getting-started.md#ubuntu-2404-needs-one-kernel-setting-first) itself, unpacks the newest release into `/opt/yato`, prints the DNS records to create, and starts the stack with Caddy serving HTTPS. [Starting YATO on a server](docs/getting-started.md#starting-yato-on-a-server) walks through its questions, and [Operating the instance](docs/diving-deeper/operating.md) covers re-running it to upgrade or change answers.

Every question has a flag and `--yes` takes the defaults, so unattended installs work too; `sh install.sh --help` lists the flags. YATO should behave correctly in any Docker-compatible x86_64 environment, but we recommend **Debian 13** or **Ubuntu LTS**: we run our tests and our own instances mainly on those platforms.

### From a release bundle

The published images are `linux/amd64` only. To run a release by hand instead, download `yato-vX.Y.Z.tar.gz` from the [Releases page](https://github.com/cnrkuo/yato-judge/releases), then [run the script from the bundle](docs/getting-started.md#running-a-downloaded-bundle-by-hand). In commands that name `compose.prod.yaml` or `.env.production`, run them inside `yato/`.

Before you upgrade, back up the database: migrations run at start-up. [Operating the instance](docs/diving-deeper/operating.md#design-decisions) covers the upgrade and what else to back up.

## Reverse Proxy

You **must** serve the website through a TLS reverse proxy. [Serving the site through TLS](docs/getting-started.md#serving-the-site-through-tls) has a Caddy example and explains when to set `TRUSTED_PROXIES`, which governs `X-Forwarded-Proto` as well as `X-Forwarded-For`. If it is needed and left unset, forms are refused.

If the proxy runs on the Docker host but `WEB_BIND` is wider than loopback, you can set `TRUSTED_PROXIES` to `gateway`:

- **Do not** do this on rootless Docker or Docker Desktop: direct visitors can appear to come from the gateway there, and could claim any address. Keep `WEB_BIND` on loopback instead.
- `gateway` stands for the IPv4 gateway only. If the proxy reaches the web container over IPv6, which Docker Compose does not enable by default, list the address it connects from.

A rate-limited attempt gets HTTP 429 (Too Many Requests) with a message that says how many minutes to wait. To clear the counts, see [Troubleshooting a stuck site](docs/diving-deeper/operating.md#troubleshooting-a-stuck-site).

## Releasing

Push a version tag, and the workflow does the rest: see [Releasing a version](docs/diving-deeper/operating.md#releasing-a-version). After the first release, make the three packages `ghcr.io/cnrkuo/yato-judge/{api,web,judge}` public by hand in their settings: GitHub creates them private.

## Credits

&copy; 2026 Conor Kuo et al. Licensed under [Apache 2.0](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE).  
Built with love for the open-source community, with help from [Claude Code](https://claude.com/product/claude-code).

Special thanks to [Sky Online Judge](https://github.com/TFcis/SkyOnlinejudge) for architectural inspiration.

The C++ reference is an offline copy of [cppreference.com](https://en.cppreference.com/), &copy; cppreference.com and its contributors, packaged by [PeterFeicht/cppreference-doc](https://github.com/PeterFeicht/cppreference-doc) and licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) and the [GFDL](https://www.gnu.org/licenses/fdl.html).
