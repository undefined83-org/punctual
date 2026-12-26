---
title: Migrations and backup
description: "How the database schema is changed, and what to back up."
sidebar:
  order: 3
---

## Migrations

The database schema is changed by migration files in `PUNCTUAL_MIGRATIONS_PATH`. The server does
not run them itself. Run this with the new version's image before you start it:

```sh
node scripts/migrate.ts up     # apply everything that is missing
node scripts/migrate.ts down   # undo the newest one
```

The [self-host kit](/getting-started/self-host/) does this on every start.

## Backup

All state is in PostgreSQL: jobs, their check-in keys, runs and the alert queue. Back up
that database with your usual PostgreSQL tools.

## Data kept

Runs are kept for 400 days. A daily task removes older ones, so the database does not keep
growing.
