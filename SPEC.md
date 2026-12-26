# Punctual: specification of the first version

The screen shows the product's name only through the message `product_name` in `messages/en-GB.json`.

## What it does

A scheduled job (a backup, an index refresh) sends one web request when it finishes. This product
knows when to expect it. If the request does not arrive within an allowed delay, your
phone gets an alert. One screen shows every job on a time line of the day, with
**history charts, because they show whether something failed earlier**.

One person signs in. It is not a public status page.

## Words

- **Job**: something that should run on a schedule. **Check-in**: the web request it sends.
- **Due**: the moment a run is expected. **Grace**: the allowed delay after that.
- **Slot**: one due moment. Each slot ends in exactly one run.

## Schedule

`{"kind":"every","seconds":N}` (300 to 31 536 000) or `{"kind":"cron","expr":"0 3 * * *","tz":"Asia/Jerusalem"}`
(five fields, at least 5 minutes between firings, an IANA zone). Cron times are read in `tz`,
including across daylight-saving changes (cron-parser). Grace is 60 seconds to 7 days.

## Rules

`jobs.next_due_at` is the open slot, `null` for a new or a paused job.

1. **Check-in at time t** (`src/lib/server/checkin.ts`)
   - An open slot whose due moment is at most 60 s ahead, or has passed, is what the check-in
     answers: the run gets `due_at` = that slot. Before that the check-in is an extra run with
     `due_at` null (someone ran the job by hand).
   - Outcome: `failed` for `/fail` or an exit code other than 0; `late` when t is after due + grace;
     otherwise `ok`.
   - If the newest run is `missed` and no slot later than it is due yet, the check-in is that
     slot's late run: that row becomes `late` (or `failed`) with `finished_at` = t. It is not a
     second row.
   - The next slot is the first due moment after the answered one that lies after t. For `every` it
     is t + seconds, also when the check-in came early: an interval counts from the newest one.
   - A first check-in of a new job opens its first slot. A paused job records the run and stays
     paused.
   - `/start` only stores `started_at` on the job; the next check-in within 7 days takes it, so
     the run knows how long it took.
2. **Every minute** (`src/lib/server/deadlines.ts`), for each job with `next_due_at + grace < now`:
   record a `missed` run for that slot and open the next one. Catch up slot by slot, at most 500 per
   job and tick. Lock each job row, so a check-in at the same moment and this pass cannot both
   answer a slot.
3. **Our own outage.** `heartbeat.at` is updated by every pass. When the gap since the last pass is over
   5 minutes, slots whose window (due to due + grace) touches the gap become `unknown`, never
   `missed`: the check-in may have come while nobody listened. The last outage is kept, because a
   slot due in it can expire later. One alert says when we were away and
   how many jobs could not be checked; none when that is zero. An `unknown` run never changes a job's status.
4. **Status**, derived when read (`src/lib/server/status.ts`): `paused`; `new` (no run yet);
   `failed` or `missed` when the newest answered run is that; `late` when now is after
   `next_due_at` and before its deadline; otherwise `ok`. `failed`/`missed` wins over `late`.
5. **Alerts** (`src/lib/server/alerts.ts`): one when a job goes from fine to `missed` or `failed`,
   none for further bad runs in a row, one when it is fine again. Queued with pg-boss in the same
   transaction as the run. Retried with backoff for up to an hour, then dead-lettered and logged.
   Idempotent by alert id. Changing a job's schedule or grace, pausing or deleting it sends nothing.
6. Editing the schedule reopens the slot: next due after now (`every`: last check-in +
   seconds, or a whole interval from now when that has passed). Resume does the same. Neither records missed runs for the past.
7. Runs are kept 400 days; a daily job prunes them.

## Check-in address (no sign-in; the key is the secret)

`GET|POST|HEAD /in/{key}`, `/in/{key}/start`, `/in/{key}/fail`, `/in/{key}/{exit code 0-255}`.
Answers `200 ok` as text, `404` for an unknown key, `429` with `Retry-After` above 60 a minute per
key. Never cached. The key is 22 characters of base64url from 16 random bytes. It never appears in
logs.

The body of a `POST` is what the job printed (`src/lib/server/run-output.ts`), kept with the run;
`/start` ignores it. Terminal colours go, secrets become `[redacted]` (`secret-redaction.ts`,
and the job's own key), and then the last 100 000 characters stay. A job keeps the newest 100
outputs of failed runs and the newest 100 of the others. At most 512 KiB is read, for at most 10 s; a
body that is larger, stalls or breaks off never costs the check-in.

## Health address (no sign-in)

`GET|HEAD /health/{job id}` answers `{"status": <rule 4>}` with `503` for `failed` and `missed`, else
`200`; `404` for an unknown job, `429` above 60 a minute per job. Never cached. A status page or an
uptime monitor checks it. It gives away no name, time or output, and the check-in key is not in it.

## REST API (`/api/v1`, the signed-in admin's session only; 401 otherwise)

Shapes are the zod schemas in `src/lib/jobs/schema.ts`; both sides use them. Errors are
`{"error": code, "message": English text for developers, "request_id"}`; the screen turns codes into messages.
Writes need the auth SDK's CSRF check (see `hooks.server.ts`).

| Route | Answer |
|---|---|
| `GET /jobs?tz=IANA` | `jobsOutput`, with an ETag. `days` counts calendar days in `tz` |
| `POST /jobs` (`jobInput`) | 201 `jobOutput` |
| `GET /jobs/{id}?tz=` | `jobOutput`; 404 `job_not_found` |
| `PATCH /jobs/{id}` (`jobPatch`) | `jobOutput`; `{"paused":true}` pauses |
| `DELETE /jobs/{id}` | 204; its runs go too |
| `GET /jobs/{id}/runs?before=ID&bad=1&q=TEXT` | `runsOutput`, 30 per page, newest first; `bad=1` only `missed`, `late` and `failed`; `q` only runs whose output contains the text |
| `GET /jobs/{id}/runs/{run}/output` | `runOutput`; 404 `output_not_found` |
| `POST /alerts/test` | 204 sent, 409 `alerts_not_configured`, 502 `alert_not_sent` |

`GET /healthz` is `{"ok":true,"revision"}`; `/readyz` checks the database.

## Alert channels

`src/lib/server/channels.ts`: push, ntfy, Slack, Discord, Telegram and a signed webhook (Standard Webhooks).
Every set-up channel gets every alert as its own `alert-send` job with its own id, so one that is down
neither holds up nor repeats the others.

The push channel: `POST {PUSH_URL}` with a bearer token and JSON `{title,body,link,idempotencyKey}` (title up to 100
characters, body up to 500). Any answer but 2xx is tried again under the same key, which rings once.
Behind an `AlertChannel` interface. `link` opens the job: `{PUBLIC_URL}/?job={id}`.

## Settings (one zod-checked module, `src/lib/server/config.ts`)

Prefix `PUNCTUAL_`: `DATABASE_URL`, `LISTEN_ADDR`, `PUBLIC_URL`, `SESSION_KEY`, `LOG_LEVEL`, `MIGRATIONS_PATH`, `WORKER`,
`TIME_ZONE` (named in alerts for jobs without a zone of their own),
`OIDC_*`, `PUSH_*`, `NTFY_*`, `SLACK_*`,
`DISCORD_*`, `TELEGRAM_*`, `WEBHOOK_*`. Without a channel the product starts, says "Alerts are off" on the screen, and records no alert.

## Screen

The Day design: headline, "Add job", one row per job on a shared time axis with "Now", bad
jobs first; a row opens its details below it.

- **Range** switch: Day (18 h back, 6 h ahead), Week, 90 days. In the address (`?range=`).
  Day and Week draw `runs`; 90 days draws `days`, one cell per calendar day, coloured by
  its worst outcome.
- **An opened job** (`?job=`): schedule, next expected, alert delay; a 90-day grid; a chart of
  how long each of the last 30 runs took, with bad runs marked; the list of runs with a "Only problems" filter
  and a search in outputs; a run opens to show when it was due, how far off it was, and its output with a
  copy button (the newest failed run with an output opens by itself);
  the line to connect the job, with a copy button; Edit, Pause, Delete.
- Works at 360 px wide, by keyboard, and in light and dark. Colour is never the only sign.
