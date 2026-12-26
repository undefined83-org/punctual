# Punctual

A self-hosted cron and backup monitor that keeps what your jobs printed, with
[Healthchecks.io](https://healthchecks.io)-compatible `/start`, `/fail` and `/<exit code>` addresses.

A job calls its address when it finishes. When the call does not come in time, or the job fails,
Punctual alerts you, and the failed run is one tap away with its output.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/day-dark.webp">
  <img src="docs/images/day-light.webp" alt="The day of ten jobs on a time line: one failed, one missed, one late, the others in time">
</picture>

<table>
  <tr>
    <td width="70%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/output-dark.webp">
        <img src="docs/images/output-light.webp" alt="A failed job, opened: its last 90 days, how long each run took, and the error it printed">
      </picture>
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark.webp">
        <img src="docs/images/phone-light.webp" alt="The same day on a phone">
      </picture>
    </td>
  </tr>
</table>

## What it does

- **Shows the whole day.** Every job on one time line, for a day, a week or 90 days: in time, late, missed, failed.
- **Keeps the output.** The end of what each run printed, searchable, with known kinds of secret removed.
- **Alerts where you are.** ntfy, Telegram, Slack, Discord or a signed webhook. One alert when a job breaks
  and one when it works again.
- **Tells its own outages apart.** Runs it could not see are marked unknown, not missed.
- **Speaks to your status page.** Each job has a health address that a status page or uptime monitor can check.

It is made for one person, who signs in and sees every job.

## Run it

You need Docker with Compose 2.24 or later, and free ports 80 and 443.

```sh
git clone https://github.com/undefined83-org/punctual.git
cd punctual/self-host
sh setup.sh jobs.example.com you@example.com   # without an address: https://jobs.localhost
docker compose up -d
```

This starts Punctual, PostgreSQL, a sign-in ([Dex](https://dexidp.io)) and HTTPS ([Caddy](https://caddyserver.com)).
`setup.sh` shows your password once. To set up alerts, updates, backups or another sign-in, see
[Self-host](docs/src/content/docs/getting-started/self-host.md).

## Connect a job

Add a job on the screen and copy its key. Then put the wrapper in front of the command. It needs only `sh` and
`curl`, and your own Punctual serves it:

```sh
curl -fsS -o /usr/local/bin/punctual https://jobs.example.com/punctual.sh
chmod +x /usr/local/bin/punctual
```

```sh
PUNCTUAL_URL=https://jobs.example.com
0 3 * * * /usr/local/bin/punctual run <key> -- /usr/local/bin/backup.sh --all
```

The wrapper sends the start, the exit code and what the job printed. If Punctual cannot be reached, the job
still runs. Or call the addresses yourself:

| Address | Records |
|---|---|
| `/in/<key>` | A run that worked |
| `/in/<key>/start` | The start, to know how long the run took |
| `/in/<key>/fail` | A failed run |
| `/in/<key>/<exit code>` | A run with that exit code; anything but 0 failed |

The body of a `POST` is kept as the output. Coming from Healthchecks, you only replace the address.
[Connect a job](docs/src/content/docs/using/connect-a-job.md) has examples for Kubernetes, systemd, GitLab and Node.

## Documentation

[Read the docs](docs/src/content/docs/), or the [API description](openapi.json).

**Companion tools:** [Statuspage](https://github.com/undefined83-org/statuspage), a self-hosted public status page.

## Work on it

Node 22, pnpm and PostgreSQL 16.

```sh
pnpm install
pnpm check && pnpm lint && pnpm test
TEST_DATABASE_URL=postgres://… pnpm test:integration
```

It is a [SvelteKit](https://svelte.dev) app; [SPEC.md](SPEC.md) says how it behaves and why.

## Security and licence

Report a vulnerability [privately](SECURITY.md). Punctual is free software under the
[GNU AGPL 3.0 or later](LICENSE); its parts are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
