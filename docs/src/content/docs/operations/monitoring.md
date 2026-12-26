---
title: Monitoring
description: "How to tell the server is healthy."
sidebar:
  order: 4
---

## Health checks

| Address | Answer | Use |
|---|---|---|
| `GET /healthz` | `{"ok":true,"revision":"<git sha>"}` | The process is up, and which version runs |
| `GET /readyz` | Checks the database | The server can serve requests |

## What normal looks like

- The pass runs every minute. A gap of more than 5 minutes is reported as an outage
  alert and its slots become `unknown`; see [When the product was offline](/features/own-outage/).
- The screen does not say "Alerts are off".
- A test alert reaches the phone.

## Logs

Alerts that could not be sent for an hour are logged. Check-in keys never appear in logs.
