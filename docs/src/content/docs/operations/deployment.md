---
title: Deployment
description: "What the server needs to run."
sidebar:
  order: 1
---

To run everything on one machine with Docker Compose, use the ready-made kit:
[Self-host](/getting-started/self-host/). This page is for your own set-up.

## What it needs

- The server process, built from the repository.
- A PostgreSQL database. It holds jobs, runs and the alert queue.
- A channel for alerts (optional), such as ntfy or Telegram; see [Alerts](/features/alerts/#channels).
- An OpenID Connect provider for sign-in.
- A VPN or private network for the screen and the API. The check-in address must be
  reachable from every place where a job runs.

## Steps

1. Create the database and set `PUNCTUAL_DATABASE_URL`.
2. Run `node scripts/migrate.ts up` in the image; see [Migrations and backup](/operations/migrations-and-backup/).
3. Set the other [settings](/operations/configuration/), at least `PUNCTUAL_PUBLIC_URL`,
   `PUNCTUAL_SESSION_KEY` and `PUNCTUAL_OIDC_*`.
4. Start the server.
5. Check `GET /healthz` and `GET /readyz`; see [Monitoring](/operations/monitoring/).
6. Sign in, and send a test alert with `POST /api/v1/alerts/test`.
