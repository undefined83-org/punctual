---
title: Error codes
description: "The error codes the REST API returns."
sidebar:
  order: 3
---

An error answer looks like this:

```json
{"error": "job_not_found", "message": "English text for developers", "request_id": "…"}
```

Programs should use `error`. `message` is for people reading logs; the screen shows its own
text for each code. Quote `request_id` when you report a problem.

| Code | Meaning |
|---|---|
| `unauthorized` | No valid session |
| `forbidden` | The request is not allowed |
| `job_not_found` | No job with that id |
| `output_not_found` | The run kept no output, or the job has no such run |
| `invalid_body` | The body does not match the expected shape, or (with `413`) is larger than 16 KiB |
| `invalid_schedule` | The schedule cannot be read |
| `schedule_too_often` | The cron schedule fires less than 5 minutes apart |
| `invalid_time_zone` | The time zone is not a known IANA zone |
| `alerts_not_configured` | No alert channel is set |
| `alert_not_sent` | At least one alert channel refused the alert; the message names it |
| `rate_limited` | Too many requests |
| `internal` | Something went wrong on the server |
