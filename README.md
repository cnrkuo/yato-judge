# cnrkuo/yato-judge

**YATO Judge** stands for **Y**et **A**nother **T**rashy **O**nline **Judge**, an open-source online judge with support for varoius programming languages and features specifically for computer labs in schools. It is written in full-stack TypeScript ([React Router](https://reactrouter.com/) + [NestJS](https://nestjs.com/) + [oRPC](https://orpc.dev/)) with [nsjail](https://github.com/google/nsjail) serving as the judge daemon.

## Demo

You can visit the fully-functional demo site at <https://yato.cnrkuo.cc>; it runs on a 4C4G VPS running Ubuntu 24.04 in Los Angeles. Quick preview:

![Homepage](./docs/photos/home.png)
![Problem page](./docs/photos/problem.png)
![Submission page](./docs/photos/submission.png)

## Deployment

For most users, the most convenient way of getting it running is Docker Compose:

1. Install [Git](https://git-scm.com/), [Docker](https://www.docker.com/) and [Docker Compose](https://docs.docker.com/compose/).
2. Clone the repository with `git clone https://github.com/cnrkuo/yato-judge.git`.
3. Locate with `cd yato-judge`.
4. Run `sh docker/prod.sh`.
5. Configure a reverse proxy.

You should see the system up and running with automatic configuration after these steps.

Although YATO is expected to behave properly in any Docker-compatible x86_64 environment, we recommend deploying it on **Debian 13** or **Ubuntu LTS**, as those are the platforms on which we mainly run our tests and deploy our own instances. On Ubuntu 24.04 and later, allow unprivileged user namespaces before installing:

```sh
echo 'kernel.apparmor_restrict_unprivileged_userns = 0' | sudo tee /etc/sysctl.d/99-yato.conf
sudo sysctl --system
```

Manual installation is possible, but not yet practical at this (rather early) stage of development. Detailed documentation on this will be available soon.

## Reverse Proxy

The Web site **MUST** be served through a TLS reverse proxy, and we recommend [Caddy](https://caddyserver.com/). An example `/etc/caddy/Caddyfile` looks like this:

```caddyfile
yato.example.net {
    encode zstd gzip

    request_body {
        max_size 256MB
    }

    reverse_proxy 127.0.0.1:3000
}
```

For the IP restriction and login rate-limit features to work, the proxy must reach the Web container from a loopback or private address and set the `X-Forwarded-For` header to the visitor’s address. YATO trusts that header only from such addresses; without it, every visitor appears to come from the proxy. Caddy does this out of the box.

A refused attempt gets HTTP 429 (Too Many Requests), with a message saying how many minutes to wait. The counts are kept in the API's memory, so restarting the API clears them all, for instance to let a locked-out administrator back in:

```sh
docker compose -f compose.prod.yaml --env-file .env.production restart api
```

## Credits

&copy; 2026 Conor Kuo et al. Licensed under [Apache 2.0](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE).  
Made with love for the open-source community, with help from [Claude Code](https://claude.com/product/claude-code).

Special thanks to [Sky Online Judge](https://github.com/TFcis/SkyOnlinejudge) for architectural inspiration.
