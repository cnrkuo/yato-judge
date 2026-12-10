# cnrkuo/yato-judge

[![ci status](https://img.shields.io/github/actions/workflow/status/cnrkuo/yato-judge/ci.yaml)](https://github.com/cnrkuo/yato-judge/actions/workflows/ci.yaml)
[![release](https://img.shields.io/github/v/release/cnrkuo/yato-judge)](https://github.com/cnrkuo/yato-judge/releases/)
[![license](https://shields.io/badge/license-Apache%202.0-blue)](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE)
[![codecov](https://codecov.io/gh/cnrkuo/yato-judge/branch/master/graph/badge.svg)](https://codecov.io/gh/cnrkuo/yato-judge)

English | [正體中文](README.zh-TW.md)

**YATO Judge** stands for **Y**et **A**nother **T**rashy **O**nline **Judge**: an open-source online judge for school computer labs, with support for multiple programming languages. It is a full-stack TypeScript application ([React Router](https://reactrouter.com/) + [NestJS](https://nestjs.com/) + [oRPC](https://orpc.dev/)), and a [Go](https://go.dev/) judge daemon runs every submission in an [nsjail](https://github.com/google/nsjail) sandbox.

## Demo

A live demo site runs at <https://yato.cnrkuo.cc> on a 4C4G VPS in Los Angeles (Ubuntu 24.04). Quick preview:

![Home page](https://upload.cc/i1/2026/12/10/CBI9GP.png)
![Problem page](https://upload.cc/i1/2026/12/10/dvMxYu.png)
![Submission page](https://upload.cc/i1/2026/12/10/QXALhs.png)

## Deployment

Docker Compose is the simplest way to run YATO. Install [Git](https://git-scm.com/), [Docker](https://www.docker.com/) and [Docker Compose](https://docs.docker.com/compose/), then follow [Starting YATO on a server](docs/getting-started.md#starting-yato-on-a-server). Ubuntu 24.04 and later need [one kernel setting](docs/getting-started.md#ubuntu-2404-needs-one-kernel-setting-first) before installing. Finish by configuring a [reverse proxy](#reverse-proxy).

YATO should behave correctly in any Docker-compatible x86_64 environment, but we recommend **Debian 13** or **Ubuntu LTS**: we run our tests and our own instances mainly on those platforms. You can install YATO manually, but we do not yet recommend it this early in development. We will publish a detailed guide soon.

### From a release

Once a version has been released, an x86_64 server needs only Docker: no clone and no build. The published images are `linux/amd64` only. Download `yato-vX.Y.Z.tar.gz` from the [Releases page](https://github.com/cnrkuo/yato-judge/releases), then [run the script from the bundle](docs/getting-started.md#running-the-script). In commands that name `compose.prod.yaml` or `.env.production`, run them inside `yato/`.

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
