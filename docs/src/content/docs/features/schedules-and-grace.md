---
title: Schedules and grace
description: "How a job says when it should run, and how late it may be."
sidebar:
  order: 1
---

Each job has a schedule and a grace. The schedule gives the **due** moments; the grace is
the delay allowed after each one.

## Schedules

| Kind | Example | Limits |
|---|---|---|
| Every | `{"kind":"every","seconds":3600}` | 300 to 31 536 000 seconds (5 minutes to 365 days) |
| Cron | `{"kind":"cron","expr":"0 3 * * *","tz":"Europe/London"}` | Five fields, at least 5 minutes between firings, an IANA time zone |

Cron times are read in the job's time zone, also across daylight-saving changes.

For an **every** schedule, the next due moment is counted from the last check-in:
check-in time plus the seconds. Every check-in counts, also an extra run.

## Grace

The grace is 60 seconds to 7 days. A check-in that arrives after due plus grace is `late`.
If nothing has arrived by then, the slot is recorded as `missed`, within about a minute.

## How a check-in is matched to a slot

```mermaid
flowchart LR
    a[More than 60 s before due] -->|extra run, no slot| x[ ]
    b[From 60 s before due to due + grace] --> ok[ok]
    c[After due + grace] --> late[late]
```

- A check-in from 60 seconds before the due moment onwards answers that slot.
- A check-in earlier than that is an **extra run** (for example, someone ran the job by
  hand). It is recorded but answers no slot.
- `/fail` or an exit code other than 0 makes the run `failed`, whatever the time.
- If a slot was already recorded as `missed` and the check-in comes before the next slot is
  due, that same run becomes `late` (or `failed`). There is no second run.
- The next slot is the first due moment after the answered one that lies after the check-in.

## Status of a job

| Status | When |
|---|---|
| `new` | No run yet |
| `paused` | The job is paused |
| `failed`, `missed` | The newest answered run is that |
| `late` | The due moment has passed and the grace has not ended yet |
| `ok` | Otherwise |

`failed` and `missed` win over `late`.
