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

Although YATO is expected to behave properly in any Docker-compatible x86_64 environment, we recommend deploying it on **Debian 13**, as this is the platform on which we mainly run our tests. If your choice of distribution is limited, choose Ubuntu or (open)SUSE, and **avoid distributions that use musl libc by default** (e.g., Alpine Linux).

Manual installation is possible, but not yet practical at this stage of development. Detailed documentation on this will be available soon.

## Accounts for a school

YATO can be run for a class, with the accounts made by teachers and each student tied to their machine in the computer lab.

- **Bulk import** (Admin → Import users): upload a CSV or text file, or paste the lines, one user per line: `username, e-mail, password, allowed IP`. The allowed IP part is optional and may list several addresses or networks separated by spaces, such as `192.168.222.27` or `10.1.5.0/24`. Files saved by spreadsheets work: a header row, quoted fields and Windows line endings are fine. Lines starting with `#` are skipped. Every account is created, or none: a line that breaks a rule, or whose username or e-mail is already registered, refuses the whole import, and the page names the lines to fix. At most 300 users at a time.
- **IP restriction**: the switch at the top of the admin page. While it is on, an account with allowed IP addresses can log in and use the site only from them; a session opened elsewhere counts as logged out until the switch is off or the student is back at their machine. Accounts without allowed addresses, and administrators, are never held back. Change an account's allowed addresses on its admin page.
- **Problem variants**: write one tag on several lines of a contest's problem list (`A 12`, `A 15`), and each participant gets one of those problems by the last number of their first allowed IP (`192.168.222.27` is 27): even numbers the first, odd numbers the second, and `number mod 3` and so on for more. A participant without an allowed IP gets the first.
- **Usernames**: users cannot change their own; administrators can, on the user's admin page.

**Set `TRUSTED_PROXIES`** (in `.env.production`) to the address or network your reverse proxy reaches the Web app from, such as `127.0.0.1`, or with Docker Compose the gateway of its network (often `172.18.0.1`). The Web app then believes `X-Forwarded-For` only from those. Without it, any private address counts as a proxy, so a student at a lab machine could send their own header and claim another machine's address.

**Each lab machine must reach YATO under its own address.** Behind NAT, every machine shares one address, and the restriction cannot tell them apart.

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
