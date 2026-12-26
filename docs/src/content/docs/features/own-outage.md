---
title: When the product was offline
description: "What happens to runs that were due while the product itself was not running."
sidebar:
  order: 6
---

If the product is not running, it cannot tell whether a job checked in. It does not
pretend that the job missed.

## How it notices

Every minute a pass records the time in a heartbeat. When the gap since the last pass is
over 5 minutes, the product was away.

## What it records

Slots whose window (from due to due plus grace) touches the gap are recorded as `unknown`,
never `missed`. An `unknown` run never changes a job's status and sends no alert of its own.

One alert says when the product was away and how many jobs could not be checked.
