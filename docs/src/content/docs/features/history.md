---
title: History
description: "How the product keeps and shows past runs of a job."
sidebar:
  order: 4
---

Every check-in, and every slot without one, is a **run**. Runs are kept for 400 days; a
daily task removes older ones.

## Outcomes of a run

| Outcome | Meaning |
|---|---|
| `ok` | Checked in in time |
| `late` | Checked in after due plus grace |
| `failed` | Called `/fail` or sent an exit code other than 0 |
| `missed` | No check-in by due plus grace |
| `unknown` | The product was offline, so it could not tell |

## What an opened job shows

- its schedule, the next expected time and the alert delay (grace);
- a 90-day grid, one cell per calendar day, coloured by that day's worst outcome;
- a chart of how long each of the last 30 runs took, with bad runs marked;
- the list of runs, newest first, with an **Only problems** filter that keeps `missed`,
  `late` and `failed`, and a **Search in outputs** box;
- the line to connect the job, with a copy button.

Colour is never the only sign of an outcome.

A duration is known only when the job sent a [start signal](/using/connect-a-job/#start-signal-for-durations).

A job can also send [what it printed](/reference/check-in-address/#job-output). It is kept with the
run.

## What an opened run shows

Select a run to see when it was due, how long before or after that it started or finished, and what the
job printed, with a copy button. When you open a job, its newest failed run with an output is
already open.

**Search in outputs** keeps only the runs whose output contains your text, in any letter case.

The same data is in the API: `runs`, `days` and `GET /jobs/{id}/runs`; see
[REST API](/reference/api/).
