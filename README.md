# cnrkuo/yato-judge

[![codecov](https://codecov.io/gh/cnrkuo/yato-judge/branch/master/graph/badge.svg)](https://codecov.io/gh/cnrkuo/yato-judge)

**YATO Judge** stands for **Y**et **A**nother **T**rashy **O**nline **Judge**: an open-source online judge for school computer labs, with support for multiple programming languages. It is a full-stack TypeScript application ([React Router](https://reactrouter.com/) + [NestJS](https://nestjs.com/) + [oRPC](https://orpc.dev/)), and a [Go](https://go.dev/) judge daemon runs every submission in an [nsjail](https://github.com/google/nsjail) sandbox.

## Demo

A live demo site runs at <https://yato.cnrkuo.cc> on a 4C4G VPS in Los Angeles (Ubuntu 24.04). Quick preview:

![Home page](https://upload.cc/i1/2026/12/08/92TaLj.png)
![Problem page](https://upload.cc/i1/2026/12/08/HKnqv8.png)
![Submission page](https://upload.cc/i1/2026/12/08/ijeUFH.png)

## Deployment

Docker Compose is the simplest way to run YATO:

1. Install [Git](https://git-scm.com/), [Docker](https://www.docker.com/) and [Docker Compose](https://docs.docker.com/compose/).
2. Clone the repository: `git clone https://github.com/cnrkuo/yato-judge.git`.
3. Enter the directory: `cd yato-judge`.
4. Run `sh docker/prod.sh`.
5. Configure a reverse proxy.

Docker Compose configures the site automatically; the reverse proxy section covers the final step.

YATO should behave correctly in any Docker-compatible x86_64 environment, but we recommend **Debian 13** or **Ubuntu LTS**: we run our tests and our own instances mainly on those platforms. On Ubuntu 24.04 and later, allow unprivileged user namespaces before installing:

```sh
echo 'kernel.apparmor_restrict_unprivileged_userns = 0' | sudo tee /etc/sysctl.d/99-yato.conf
sudo sysctl --system
```

You can install YATO manually, but we do not yet recommend it this early in development. We will publish a detailed guide soon.

### From a release

Once a version has been released, an x86_64 server needs only Docker: no clone and no build. The published images are `linux/amd64` only. Download `yato-vX.Y.Z.tar.gz` from the [Releases page](https://github.com/cnrkuo/yato-judge/releases), then:

```sh
tar -xzf yato-vX.Y.Z.tar.gz
sh yato/docker/prod.sh
```

To upgrade, back up the database first (migrations run at start-up), unpack the new bundle in the same place, and run `sh yato/docker/prod.sh` again. Your secrets stay in `yato/.env.production`; keep that file. The Ubuntu setting above and the reverse proxy below apply here too. In commands that name `compose.prod.yaml` or `.env.production`, run them inside `yato/`.

## Reverse Proxy

You **must** serve the website through a TLS reverse proxy; we recommend [Caddy](https://caddyserver.com/). An example `/etc/caddy/Caddyfile` looks like this:

```caddyfile
yato.example.net {
    encode zstd gzip

    request_body {
        max_size 256MB
    }

    reverse_proxy 127.0.0.1:3000
}
```

For the IP restriction and login rate-limit features to work, the proxy must add the visitor's address to the `X-Forwarded-For` header, as Caddy does out of the box. YATO trusts that header, and `X-Forwarded-Proto`, only from the proxies named in `TRUSTED_PROXIES`. With Docker Compose, a proxy on the Docker host is trusted by default while `WEB_BIND` is loopback (`127.0.0.1`, the default). **Otherwise set `TRUSTED_PROXIES` in `.env.production`**: to the proxy's address or network if it runs elsewhere, such as on another machine or in a container, or to `gateway` if it runs on the Docker host but `WEB_BIND` is wider. Without it every visitor appears to come from the proxy and forms are refused. Do not use `gateway` with a wider `WEB_BIND` on rootless Docker or Docker Desktop: direct visitors can appear to come from the gateway there, and could claim any address, so keep `WEB_BIND` on loopback. `gateway` stands for the IPv4 gateway only: if the proxy reaches the web container over IPv6, which Docker Compose does not enable by default, list the address it connects from in `TRUSTED_PROXIES`. Without Compose, only a proxy on loopback is trusted by default.

A refused attempt gets HTTP 429 (Too Many Requests) with a message that says how many minutes to wait. The API keeps the counts in memory, so restarting it clears them all — for instance, to let a locked-out administrator back in:

```sh
docker compose -f compose.prod.yaml --env-file .env.production restart api
```

## Judge

The judge daemon lives in `judge/`: a Go module with no dependencies outside the standard library, plus `judge/init/yato-init.c`, a small static C program that runs as PID 1 inside every jail. Its configuration is documented in `judge/config.example.json`.

With Go installed, `pnpm test:judge` runs the unit tests and `pnpm lint:judge` runs `gofmt`, `go vet` and `staticcheck`. The tests that start real jails skip themselves without nsjail; `pnpm test:coverage:judge` runs every test inside the judge's Docker image instead, with the container's privileges, and writes a coverage report to `coverage/judge`. On an SELinux host, set `YATO_CHECK_DOCKER_OPTS="--security-opt label=disable"` first.

## Releasing

Push a version tag:

```sh
git tag vX.Y.Z && git push origin vX.Y.Z
```

The Release workflow runs CI, publishes the images that passed it to `ghcr.io/cnrkuo/yato-judge/{api,web,judge}`, and creates a GitHub release with the bundle. `latest` moves only for the highest version. After the first release, make the three packages public by hand in their settings: GitHub creates them private.

## Credits

&copy; 2026 Conor Kuo et al. Licensed under [Apache 2.0](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE).  
Built with love for the open-source community, with help from [Claude Code](https://claude.com/product/claude-code).

Special thanks to [Sky Online Judge](https://github.com/TFcis/SkyOnlinejudge) for architectural inspiration.
