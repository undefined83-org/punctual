---
title: Connect a job
description: "Make a scheduled job check in when it finishes, without letting the check-in break the job."
---

A job checks in by calling its check-in address when it finishes. You find the address
on the opened job, next to a copy button. It looks like `https://jobs.example.com/in/<key>`.
The addresses are described in [Check-in address](/reference/check-in-address/).

## Rules for every check-in

- **Never let the check-in break the job.** Give it a time limit and ignore its errors.
- **Retry a few times.** A short network fault should not turn into a missed run.
- **Report failures.** Call `/fail`, or send the exit code as `/{code}`. Any code other
  than 0 records the run as `failed`.
- **Send a start signal** with `/start` if you want to see how long each run took.

With curl, `-m 10` stops after 10 seconds, `--retry 5` retries, `-fsS` keeps it quiet
unless something goes wrong, and `|| true` keeps the job's own result.

## The wrapper

The shortest way: put `punctual run <key> --` in front of the command. The wrapper sends the start, the
exit code and what the job printed. It needs only `sh` and `curl`, and your own Punctual serves it:

```sh
curl -fsS -o /usr/local/bin/punctual https://jobs.example.com/punctual.sh
chmod +x /usr/local/bin/punctual
```

```sh
PUNCTUAL_URL=https://jobs.example.com
0 3 * * * /usr/local/bin/punctual run <key> -- /usr/local/bin/backup.sh --all
```

- Instead of a key you can give the whole check-in address; then `PUNCTUAL_URL` is not needed.
- The command keeps its input, output and exit code. If Punctual cannot be reached, the job still runs,
  and the wrapper only prints a warning.
- `TERM`, `HUP` and Ctrl+C reach the command, and its own exit code is reported.
- To use a pipe or `&&`, give the command to a shell: `punctual run <key> -- sh -c 'dump | gzip > a.gz'`.
- The whole output is written to a temporary file while the job runs, and its last 100,000 bytes are sent.

## Moving from Healthchecks

Replace the ping address with the check-in address. `/start`, `/fail` and the exit code after the
address work the same, and so does an output sent as the body. `/log` and `?rid=` have no counterpart:
`/log` is answered with `404`, and `rid` is ignored.

## Crontab

```sh
0 3 * * * /usr/local/bin/backup.sh && curl -fsS -m 10 --retry 5 -o /dev/null https://jobs.example.com/in/<key> || true
```

This reports success only. A failed backup simply does not check in and becomes `missed`.

## Shell script with the exit code

A trap sends the script's exit code when it ends, whatever the reason:

```sh
#!/bin/sh
URL=https://jobs.example.com/in/<key>
curl -fsS -m 10 --retry 5 -o /dev/null "$URL/start" || true
trap 'code=$?; curl -fsS -m 10 --retry 5 -o /dev/null "$URL/$code" || true' EXIT

pg_dump shop > /var/backups/shop.sql
```

Exit code 0 records `ok` (or `late`); any other code records `failed`.

## Send what the job printed

Send the output as the body, and a failed run keeps its error message:

```sh
#!/bin/sh
URL=https://jobs.example.com/in/<key>
out=$(mktemp)
/usr/local/bin/backup.sh > "$out" 2>&1
code=$?
tail -c 100000 "$out" | curl -fsS -m 10 --retry 5 -o /dev/null --data-binary @- "$URL/$code" || true
rm -f "$out"
exit "$code"
```

Known kinds of secret are removed before the output is stored; see
[Job output](/reference/check-in-address/#job-output).

## Kubernetes CronJob

```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: index-refresh
spec:
  schedule: "0 * * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: refresh
              image: registry.example.com/index-refresh:1.4
              command: ["/bin/sh", "-c"]
              args:
                - |
                  URL=https://jobs.example.com/in/<key>
                  /app/refresh; code=$?
                  curl -fsS -m 10 --retry 5 -o /dev/null "$URL/$code" || true
                  exit $code
```

## GitLab scheduled pipeline

```yaml
refresh:
  rules:
    - if: $CI_PIPELINE_SOURCE == "schedule"
  script:
    - ./refresh.sh
  after_script:
    - |
      if [ "$CI_JOB_STATUS" = "success" ]; then path=0; else path=fail; fi
      curl -fsS -m 10 --retry 5 -o /dev/null "$CHECKIN_URL/$path" || true
```

Keep the address in a masked CI/CD variable (`CHECKIN_URL` here), not in the file.

## systemd timer

Check in from the service, after the main command:

```ini
[Service]
Type=oneshot
ExecStartPre=-/usr/bin/curl -fsS -m 10 --retry 5 -o /dev/null https://jobs.example.com/in/<key>/start
ExecStart=/usr/local/bin/backup.sh
ExecStopPost=-/bin/sh -c 'curl -fsS -m 10 --retry 5 -o /dev/null https://jobs.example.com/in/<key>/$EXIT_STATUS'
```

The `-` in front makes systemd ignore a failed check-in. `$EXIT_STATUS` is the exit code
of the main command (systemd sets it for `ExecStopPost`).

## Node

```js
const url = 'https://jobs.example.com/in/<key>';

async function checkIn(path = '') {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url + path, { signal: AbortSignal.timeout(10_000) });
      if (res.ok) return;
    } catch {
      // Network error or time-out: try again.
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

await checkIn('/start');
let code = 0;
try {
  await refreshIndex();
} catch (err) {
  console.error(err);
  code = 1;
}
await checkIn(`/${code}`);
process.exitCode = code;
```

## Start signal for durations

`/start` only stores the start time on the job. The next check-in within 7 days takes it,
so that run knows how long it took. Durations appear in the chart of the last 30 runs.
A start signal does not open or answer a slot.

## Check it worked

Run the job once. Its row on the screen shows the run. If it does not, see
[Troubleshooting](/operations/troubleshooting/).
