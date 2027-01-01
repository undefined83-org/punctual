---
title: Check-in address
description: "The addresses a job calls, and their answers."
sidebar:
  order: 2
---

No sign-in is needed; the key is the secret.

| Address | Records |
|---|---|
| `/in/{key}` | A run that worked |
| `/in/{key}/start` | Only the start time; the next check-in within 7 days takes it |
| `/in/{key}/fail` | A `failed` run |
| `/in/{key}/{code}` | A run with exit code `code` (0 to 255); anything but 0 is `failed` |

Each address accepts `GET`, `POST` and `HEAD`. 
## Job output

The body of a `POST` is kept with the run as what the job printed, whatever its content type.
`/start` ignores it.

| Rule | Value |
|---|---|
| Kept of one output | The last 100,000 characters, because errors come at the end |
| Read of one body | At most 512 KiB, for at most 10 seconds |
| Outputs kept for each job | The newest 100 of failed runs and the newest 100 of the others |

A body that is too large, stalls or breaks off never costs the check-in: the run is recorded with
the part that arrived, or without output. Send the end yourself when an output can be large, as in
[Connect a job](/using/connect-a-job/#send-what-the-job-printed).

Before anything is stored, terminal colours are removed and secrets are replaced by `[redacted]`:
private keys, well-known token formats (GitLab, GitHub, Slack, AWS, Google, OpenAI, Anthropic,
Vault, JWT), `Bearer` and `Basic` values, `Authorization: Token` and `ApiKey` headers, passwords in
addresses, values named like a password, token or key, and the job's own check-in key. This cannot recognise every secret. A password
printed on its own, or one that is a plain word, stays readable, so don't print secrets.

## Answers

| Status | Meaning |
|---|---|
| `200` with the text `ok` | Recorded |
| `404` | Unknown key |
| `429` with `Retry-After` | More than 60 check-ins a minute for this key |

Answers are never cached.

## The key

22 characters of base64url, made from 16 random bytes. It never appears in logs.

For how a check-in is matched to a slot, see [Schedules and grace](/features/schedules-and-grace/).
