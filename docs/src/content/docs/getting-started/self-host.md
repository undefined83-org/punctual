---
title: Self-host
description: "Run your own Punctual on one machine with Docker Compose: HTTPS and sign-in included."
sidebar:
  order: 3
---

One command starts everything on one machine: the screen, the check-in address, a sign-in,
the database and HTTPS. No account with anyone is needed.

## What you need

- A Linux server, or your own computer to try it, with [Docker](https://docs.docker.com/engine/install/)
  and Compose 2.24 or later.
- Free ports 80 and 443.
- For a server: a DNS record for your address, such as `jobs.example.com`, that points at it.

Run it on a different machine from the jobs it watches. When that machine goes down, Punctual
must still be there to notice.

## Install

```sh
git clone https://github.com/undefined83-org/punctual.git
cd punctual/self-host
sh setup.sh jobs.example.com you@example.com
docker compose up -d
```

`setup.sh` writes the file `.env` with your address, fresh random keys and a password for you,
which it shows once. The first start downloads the program, or builds it when that is
not possible, which takes a few minutes.

Open `https://jobs.example.com` and sign in. Caddy fetches the HTTPS certificate from
Let's Encrypt on the first visit and renews it. Then [add your first job](/getting-started/quickstart/).

**To try it on your own computer,** run `sh setup.sh` without an address and open
`https://jobs.localhost`. The certificate is made on your machine, so the browser warns once,
and `curl` needs `-k` in the check-in line.

## Turn on alerts

Fill in one or more channels in `.env`, then run `docker compose up -d` again. Without any,
the screen says that alerts are off.

| Channel | Settings |
|---|---|
| ntfy | `NTFY_URL`, and `NTFY_TOKEN` for a protected topic |
| Telegram | `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` |
| Slack | `SLACK_WEBHOOK_URL` |
| Discord | `DISCORD_WEBHOOK_URL` |
| Any other service | `WEBHOOK_URL` and `WEBHOOK_SECRET` |

How to get each address: [Channels](/features/alerts/#channels). Then choose **Send a test alert**
at the bottom of the screen.

## What runs

| Service | Purpose |
|---|---|
| `caddy` | HTTPS, and the only service with open ports |
| `punctual` | The screen, the API, the check-in address and the alerts |
| `dex` | The sign-in at `/dex`, with the one account from `.env` |
| `postgres` | All data |

`migrate` and `certificates` prepare the rest and then stop.

## Change something

Edit `.env`, then run `docker compose up -d` again.

| Setting | Effect |
|---|---|
| `DOMAIN` | The address of the screen. Check-in addresses change with it |
| `TLS_MODE=internal` | A certificate of your own, for an address that exists only in your network |
| `TIME_ZONE` | The zone in alerts about jobs without a zone of their own, such as `Europe/London` |

**A new password:** make its hash with
`docker compose exec caddy caddy hash-password --algorithm bcrypt`, and put it in
`ADMIN_PASSWORD_HASH` between single quotes. Choose a long one: the sign-in does not lock after wrong
attempts.

**Sign in with Google, GitHub, Keycloak and others:** add a
[connector](https://dexidp.io/docs/connectors/) to `dex.yaml`, and set `OPERATOR_SUBJECT` in `.env`
to your id there. One person can sign in.

**Access logs:** Caddy writes none here. If you turn them on, or put another proxy in front, leave out
the paths under `/in/`: whoever knows a check-in address can report for that job.

## Back up, update, remove

```sh
docker compose exec -T postgres pg_dump -U punctual -Fc punctual > punctual.dump   # back up
git pull && docker compose up -d --build                                           # update
docker compose down                                                                # stop, keep the data
```

Keep `.env` with the backup: its keys belong to the data.
