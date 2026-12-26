---
title: Troubleshooting
description: "Common problems, how to confirm them, and the fix."
sidebar:
  order: 5
---

## A job shows `missed`, but it ran

- **Cause:** the check-in did not reach the server, or it was sent with the wrong key.
- **Confirm:** run the check-in line by hand on the same machine. Expect `ok`.
  A `404` means the key is wrong or the job was deleted.
- **Fix:** copy the line again from the opened job. Add retries and a time limit; see
  [Connect a job](/using/connect-a-job/).

## A run is an extra run, not the slot

- **Cause:** the check-in came more than 60 seconds before the due moment.
- **Fix:** check the schedule and its time zone.

## A new job never becomes `missed`

- **Cause:** a new job is only watched after its first check-in.
- **Fix:** run the job once, or call its check-in address once.

## No alerts arrive

- **Confirm:** does the screen say "Alerts are off"? Send a test alert with
  `POST /api/v1/alerts/test`.
- **Fix:** `409 alerts_not_configured` means that no channel is set.
  `502 alert_not_sent` means that a channel refused it, and names the channel. The log line
  `test_alert_refused` or `job_failed` holds `<channel>_answered_<status>`. For Slack, Discord and Telegram,
  401, 403 or 404 usually means a wrong address or token, and a Telegram 400 a wrong chat id. For your own
  push service, 401 is a wrong `PUNCTUAL_PUSH_TOKEN`, and 400 is a link to an address the token is not made
  for, so check `PUNCTUAL_PUBLIC_URL`.

## The check-in answers `429`

- **Cause:** more than 60 check-ins a minute for the same key.
- **Fix:** wait for the time in `Retry-After`, and check why the job calls so often.

## Many runs are `unknown`

- **Cause:** the product itself was not running for more than 5 minutes.
- **Fix:** nothing to do for those runs. Find out why the server stopped.

## The API answers `401`

- **Cause:** no valid session.
- **Fix:** sign in again on the screen.
