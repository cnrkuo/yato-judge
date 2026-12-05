# cnrkuo/yato-judge

**YATO Judge** stands for **Y**et **A**nother **T**rashy **O**nline **Judge**, an open-source online judge with problems, automatic judging, contests (with live scoreboards) and training boards. It is a TypeScript monorepo with a C++ judge: a shared [oRPC](https://orpc.dev/) contract connects a [NestJS](https://nestjs.com/) API and a server-rendered [React Router](https://reactrouter.com/) Web app, and judge machines run each submission in an [nsjail](https://github.com/google/nsjail) sandbox.

| Part | Stack |
| --- | --- |
| Contract | oRPC, ArkType |
| API | NestJS 12 (node:http adapter), Drizzle ORM, PostgreSQL 18, RabbitMQ 4 |
| Web | React Router 8, React 19, Bootstrap 5.3, TanStack Query & Table |
| Judge | C++, nsjail; GCC, Clang, Python |
| Deployment | Docker Compose |

You can try it right now on <https://oj.cnrkuo.cc>.

## Installation

For most users, the most convinient way of getting it running is Docker Compose:

1. Install [Docker](https://www.docker.com/), [Docker Compose](https://docs.docker.com/compose/), [Node.js](https://nodejs.org/) v26 and [PNPM](https://pnpm.io/) v12. A `.tool-versions` file is also provided so that [asdf](https://asdf-vm.com/) can pin the versions of the latter two.
2. Run `pnpm docker:prod`.

You should see the system up and running after these steps. Postgres and RabbitMQ will start alongside the Web app, API server and judge daemon with automatic configuration.

Although YATO is expected to behave properly in any Docker-compatible x86_64 environment, we recommend deploying it on **Debian 13** or **Ubuntu 26.04 LTS**, as those are the platforms on which we mainly run our tests and deploy our own instances.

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
