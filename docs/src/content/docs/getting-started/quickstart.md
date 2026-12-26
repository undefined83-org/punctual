---
title: Quickstart
description: "Add a job, connect it and see its first check-in."
sidebar:
  order: 2
---

You need a running server and a signed-in screen. See [Self-host](/getting-started/self-host/)
if you do not have one yet.

## 1. Add a job

On the screen, choose **Add job** and fill in:

- a name, for example `nightly-backup`;
- a schedule, for example cron `0 3 * * *` in time zone `Europe/London`;
- a grace, for example 30 minutes.

The job appears as a row with status `new`. A new job is not watched yet: nothing is
missed until its first check-in arrives.

## 2. Connect it

Open the job. It shows its check-in line with a copy button, for example:

```sh
curl -fsS -m 10 --retry 5 -o /dev/null https://jobs.example.com/in/<key>
```

Add this line to the end of the job, so that it runs when the job has finished. Keep the
key secret: anyone with it can check in for this job.
[Connect a job](/using/connect-a-job/) shows the line for cron, Kubernetes, CI and others.

## 3. See the first check-in

Run the job once, or try the line by hand:

```sh
curl https://jobs.example.com/in/<key>
```

The answer is `ok`. The row on the time line now shows the run, and the job has a next
expected time. From now on, if a check-in does not arrive by the due moment plus the grace,
the job becomes `missed` and you get an alert.

## Next steps

- [Schedules and grace](/features/schedules-and-grace/)
- [Alerts](/features/alerts/)
