---
title: Health address
description: "The address that tells a status page or an uptime monitor whether a job is fine."
sidebar:
  order: 6
---

`GET` or `HEAD` `/health/{job id}`. No sign-in is needed.

| Status | Body | Meaning |
|---|---|---|
| `200` | `{"status":"ok"}` | The job is fine. Also `new`, `late` (still within its grace) and `paused` |
| `503` | `{"status":"failed"}` or `{"status":"missed"}` | The last run failed, or did not come |
| `404` | `{"status":"not_found"}` | Unknown job |
| `429` with `Retry-After` | `{"status":"too_many_requests"}` | More than 60 requests a minute for this job |

Answers are never cached. The address gives away the job's status and nothing else: no name, no
times, no output. Nobody can check in with it, so it is safe to put into another tool.

How to use it: [Show a job on a status page](/using/show-a-job-on-a-status-page/).
