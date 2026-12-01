# cnrkuo/yato-judge

**YATO Judge** stands for **Y**et **A**nother **T**rashy **O**nline **Judge**, an open-source online judge with problems, automatic judging, contests (with live scoreboards) and training boards. It is a TypeScript monorepo with a C++ judge: a shared [oRPC](https://orpc.dev/) contract connects a [NestJS](https://nestjs.com/) API and a server-rendered [React Router](https://reactrouter.com/) Web app, and judge machines run each submission in an [nsjail](https://github.com/google/nsjail) sandbox.

| Part | Stack |
| --- | --- |
| Contract | oRPC, ArkType |
| API | NestJS 12, Fastify, Drizzle ORM, PostgreSQL 18, RabbitMQ 4 |
| Web | React Router 8, React 19, Bootstrap 5.3, TanStack Query & Table |
| Judge | C++, nsjail; GCC, Clang, Python |
| Deployment | Docker Compose |

You can try it right now on <https://oj.cnrkuo.cc>.

## Installation

For most users, the most convinient way of getting it running is Docker Compose:

1. Install [Docker](https://www.docker.com/), [Docker Compose](https://docs.docker.com/compose/), [Node.js](https://nodejs.org/) v26 and [PNPM](https://pnpm.io/) v12. A `.tool-versions` file is also provided so that [asdf](https://asdf-vm.com/) can pin the versions of the latter two.
2. Run `pnpm docker:prod`.

You should see the system up and running after these steps. Postgres and RabbitMQ will start alongside the Web app, API server and judge daemon with automatic configuration.

Although YATO is expected to behave properly in any Docker-compatible x86_64 environment, we recommend deploying it on **Debian 13**, as this is the platform on which we mainly run our tests. If your choice of distribution is limited, choose Ubuntu or (open)SUSE, and **avoid distributions that use musl libc by default** (e.g., Alpine Linux).

Manual installation is possible, but not yet practical at this stage of development. Detailed documentation on this will be available soon.

## Lab exams

A contest can be held as an exam in a computer lab. In its settings:

- **Lab addresses**: one IP address or network per line, such as `192.168.222.0/24`. While the contest runs, its participants (pending, accepted, unofficial or hidden) can log in and use the site only from these addresses. A session opened elsewhere counts as logged out until the exam ends, and a login from outside is refused with the exam's name. Administrators are never held back. Before and after the exam, accounts work from anywhere.
- **Variants**: write one tag on several lines of the problem list (`A 12`, `A 15`) and each participant gets one of those problems by their machine's host number, its position in the lab network (`192.168.222.27` is 27): even hosts the first, odd hosts the second, and `host mod 3` and so on for more. A student's host number is fixed by the first machine they use during the exam, so changing seats does not change their problems. Teachers can change it on the participants page; clearing it numbers the student again from their next machine. Variants need lab addresses.
- **Seat map** (on the contest page, for administrators): every lab machine, ten to a row, with the account last seen on it. It flags students who moved from the machine they started on, two accounts on one machine, one account on two machines, and accounts in the lab that are not registered.

**Set `TRUSTED_PROXIES` for lab exams** (in `.env.production`): the address or network your reverse proxy reaches the Web app from, such as `127.0.0.1`, or with Docker Compose the gateway of its network (often `172.18.0.1`). The Web app believes `X-Forwarded-For` only from those. Without it, any private address counts as a proxy, so a student at a lab machine could send their own header and claim another machine's address, and with it another host number and variant.

**Each lab machine must reach YATO under its own address.** If the lab sits behind NAT, the restriction still works, but every student shares one host number and so gets the same variants, and the seat map shows them all on one machine.

## Running behind a reverse proxy

Serve the site through a TLS reverse proxy, such as [Caddy](https://caddyserver.com/). The proxy must reach the Web container from a loopback or private address and set `X-Forwarded-For` to the visitor's address: YATO believes that header only from such addresses, and without it every visitor appears to come from the proxy. Caddy does this out of the box, and so does nginx with `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` (included in Debian's `proxy_params`).

If the proxy runs on the same host, set `WEB_BIND=127.0.0.1` in `.env.production` and have the proxy connect to `127.0.0.1:3000` (or your `WEB_PORT`), so that the Web port cannot be reached directly. Otherwise, clients on a campus or other private network can connect to it themselves, are taken for a proxy, and can choose the address they are counted under.

Logins and registrations are rate-limited by these rules, where an IPv6 address counts by its /64 network:

| Limit | Allowed |
| --- | --- |
| Failed logins to one account from one address | 10 in 15 minutes; a successful login clears them |
| Failed logins to one account from any address | 100 in an hour |
| Logins from one address | 300 in 10 minutes |
| Registrations from one address | 100 in an hour |

A refused attempt gets HTTP 429 (Too Many Requests), with a message saying how many minutes to wait. The counts are kept in the API's memory, so restarting the API clears them all, for instance to let a locked-out administrator back in:

```sh
docker compose -f compose.prod.yaml --env-file .env.production restart api
```

**The limits rely on the visitor's real address reaching YATO.** Setups that hide it from the proxy make visitors share an address: rootless Docker or Podman port forwarding, a TCP load balancer that does not preserve client addresses, or a CDN in front that the proxy does not trust. Where visitors appear to come from a private address, they all share it, and anyone can choose the address they are counted under. Configure the proxy, and whatever forwards traffic to it, to pass on the visitor's real address.

## Credits

&copy; 2026 Conor Kuo et al. Licensed under [Apache 2.0](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE).  
Made with love for the open-source community, with help from [Claude Code](https://claude.com/product/claude-code).
