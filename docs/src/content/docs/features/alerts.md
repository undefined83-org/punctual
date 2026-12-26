---
title: Alerts
description: "When an alert is sent, and where to: ntfy, Telegram, Slack, Discord, a webhook or your own push service."
sidebar:
  order: 2
---

Alerts go to every [channel](#channels) you set up: ntfy, Telegram, Slack, Discord, a signed webhook, or
your own push service.

## When an alert is sent

- **One** alert when a job goes from fine to `missed` or `failed`.
- **None** for further bad runs in a row.
- **One** alert when the job is fine again.
- **One** alert after the product itself was offline; see
  [When the product was offline](/features/own-outage/).

Changing a job's schedule or grace, pausing it or deleting it sends nothing.

## What an alert holds

Tapping the alert opens the job on the screen (`{PUBLIC_URL}/?job={id}`).
A title over 100 characters is shortened.

## Delivery

An alert is queued in the same database transaction as the run that caused it, so it is
not lost if the server stops right after. Sending is retried with a growing delay for up to
an hour. After that the alert is set aside and logged. Each channel has its own queue entry, so one that
is down neither holds up nor repeats the others.

A sent alert is not sent again. If a channel took an alert but its answer got lost, the retry can show it
twice in ntfy, Telegram, Slack and Discord. The push service and the webhook get the alert's id with every
try, so they can drop the repeat.

## Channels

Set as many as you like in the [configuration](/operations/configuration/#alerts), then send a
[test alert](#test-alert).

| Channel | What to set | Where to get it |
|---|---|---|
| ntfy | `PUNCTUAL_NTFY_URL`, and `PUNCTUAL_NTFY_TOKEN` for a protected topic | Choose a topic name that is hard to guess, and subscribe to it in the ntfy app |
| Telegram | `PUNCTUAL_TELEGRAM_BOT_TOKEN` and `PUNCTUAL_TELEGRAM_CHAT_ID` | Create a bot with @BotFather and send it a message; the chat id is then in `https://api.telegram.org/bot<token>/getUpdates` |
| Slack | `PUNCTUAL_SLACK_WEBHOOK_URL` | An incoming webhook of a Slack app |
| Discord | `PUNCTUAL_DISCORD_WEBHOOK_URL` | Channel settings, Integrations, Webhooks |
| Webhook | `PUNCTUAL_WEBHOOK_URL` and `PUNCTUAL_WEBHOOK_SECRET` | Your own service; see [below](#the-webhook) |
| Push service | `PUNCTUAL_PUSH_URL` and `PUNCTUAL_PUSH_TOKEN` | Your own service; see [below](#the-push-service) |

These addresses and tokens let anyone write to the channel, so keep them with your other secrets.

## The webhook

Each alert is one `POST`, signed as [Standard Webhooks](https://www.standardwebhooks.com/) describes:

```json
{
  "type": "alert.missed",
  "timestamp": "2026-12-23T02:00:05.000Z",
  "data": {
    "title": "Photo backup did not run",
    "message": "Expected Wed 23 Dec, 03:30 GMT+2. No check-in within 30 minutes.",
    "link": "https://punctual.example/?job=…"
  }
}
```

`type` is `alert.missed`, `alert.failed`, `alert.recovered`, `alert.outage` or `alert.test`. Check the
signature with a Standard Webhooks library; `webhook-id` stays the same when an alert is sent again.
Make a secret with `echo "whsec_$(openssl rand -base64 32)"`.

## The push service

Each alert is one `POST` to `PUNCTUAL_PUSH_URL` with `Authorization: Bearer {PUNCTUAL_PUSH_TOKEN}`:

```json
{
  "title": "Photo backup did not run",
  "body": "Expected Wed 23 Dec, 03:30 GMT+2. No check-in within 30 minutes.",
  "link": "https://punctual.example/?job=…",
  "idempotencyKey": "<the alert id>"
}
```

Any 2xx answer means it was taken. Every other answer is tried again with the same
`idempotencyKey`, so the service must ring once per key.

## Alerts off

Without any channel the product still starts. The screen says "Alerts are off" and no
alerts are recorded. See [Configuration](/operations/configuration/).

## Test alert

**Send a test alert** on the screen, or `POST /api/v1/alerts/test`, sends one to every channel. It answers
204 when all took it, 409 `alerts_not_configured` without a channel, and 502 `alert_not_sent` when one
refused; the message names the channels that did.
