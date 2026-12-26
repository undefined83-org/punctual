---
title: REST API
description: "Every route of /api/v1, with its input, answer and errors."
sidebar:
  order: 1
---

All routes are under `/api/v1` and need the signed-in admin's session; without it they
answer `401`. Requests that change data also need the CSRF check. Times are ISO 8601.
Errors have the form described in [Error codes](/reference/error-codes/).

The same contract is in
[`openapi.json`](https://github.com/undefined83-org/punctual/blob/main/openapi.json) for client
generators. It is written from the server's own schemas, and a merge request that breaks it fails.

## Routes

| Route | Input | Answer |
|---|---|---|
| `GET /jobs?tz=<IANA zone>` | | 200 `jobsOutput`, with an ETag |
| `POST /jobs` | `jobInput` | 201 `jobOutput` |
| `GET /jobs/{id}?tz=<IANA zone>` | | 200 `jobOutput`; 404 `job_not_found` |
| `PATCH /jobs/{id}` | `jobPatch` | 200 `jobOutput` |
| `DELETE /jobs/{id}` | | 204; the job's runs are deleted too |
| `GET /jobs/{id}/runs?before=<run id>&bad=1&q=<text>` | | 200 `runsOutput` |
| `GET /jobs/{id}/runs/{run id}/output` | | 200 `runOutput`, with an ETag; 404 `output_not_found` |
| `POST /alerts/test` | | 204 sent; 409 `alerts_not_configured`; 502 `alert_not_sent` |

`tz` sets the time zone in which `days` counts calendar days.

## Shapes

### `jobInput`

| Field | Type |
|---|---|
| `name` | Text, 1 to 100 characters (spaces at the ends are removed) |
| `schedule` | `{"kind":"every","seconds":N}` or `{"kind":"cron","expr":"…","tz":"…"}` |
| `grace_seconds` | 60 to 604 800 |

### `jobPatch`

Any fields of `jobInput`, and `paused` (true or false). At least one field.
`{"paused":true}` pauses the job; `{"paused":false}` resumes it.

### `jobOutput`

| Field | Meaning |
|---|---|
| `id` | UUID |
| `name`, `schedule`, `grace_seconds` | As given |
| `status` | `new`, `ok`, `late`, `missed`, `failed` or `paused` |
| `created_at` | When the job was added |
| `next_due_at` | The open slot; `null` for a new or paused job |
| `upcoming` | Due moments from now to 7 days ahead, at most 200 |
| `runs` | Runs of the last 7 days, newest first, at most 400. For a job that runs often, only the newest run of each outcome in each 15 minutes is listed; `GET /jobs/{id}/runs` lists all |
| `last_run` | The newest run that is not `unknown`, also when older than 7 days; or `null` |
| `days` | The last 90 calendar days in the asked time zone, oldest first; days without runs are left out |
| `checkin_url` | The job's check-in address |
| `health_url` | The job's [health address](/reference/health-address/) |

### `jobsOutput`

`{"jobs": [jobOutput, …], "alerts": true}`. `alerts` is false while no alert channel is set.

### `run`

| Field | Meaning |
|---|---|
| `id` | Run id |
| `outcome` | `ok`, `late`, `missed`, `failed` or `unknown` |
| `due_at` | The slot this run answers; `null` for an extra run |
| `started_at` | From the start signal, or `null` |
| `finished_at` | When it checked in; `null` when it never did |
| `exit_code` | The exit code sent, or `null` |

### `day`

`{"date":"2026-12-01","ok":1,"late":0,"missed":0,"failed":0,"unknown":0}`: how many runs
of that day ended how.

### `runsOutput`

`{"runs": [run, …], "next": "<run id>" | null}`. 30 runs per page, newest first. Pass
`next` as `before` to get the next page. `bad=1` keeps only `missed`, `late` and `failed`.
`q` keeps only runs whose stored output contains the text, in any letter case, up to 200 characters.
Runs in this list also have `has_output`: whether the run kept what the job printed.

### `runOutput`

| Field | Meaning |
|---|---|
| `output` | What the job printed, with secrets replaced by `[redacted]` |
| `cut` | `true` when a part is missing: only the end was kept, or the body did not arrive whole |

## Example

```sh
curl -X POST https://jobs.example.com/api/v1/jobs \
  -H 'Content-Type: application/json' \
  -d '{"name":"nightly-backup","schedule":{"kind":"cron","expr":"0 3 * * *","tz":"Europe/London"},"grace_seconds":1800}'
```

The answer is `201` with the new job, including its `checkin_url`. (This needs a signed-in
session and the CSRF check, as the screen sends them.)

## Health

`GET /healthz` answers `{"ok":true,"revision":"<git sha>"}`. `GET /readyz` checks the
database. Both are outside `/api/v1`.
