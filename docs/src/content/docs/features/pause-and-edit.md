---
title: Pause and edit
description: "Change a job's schedule or grace, pause it, resume it or delete it."
sidebar:
  order: 5
---

An opened job has **Edit**, **Pause** and **Delete**.

## Edit

You can change the name, the schedule and the grace. A new schedule takes effect at once:
the next due moment is counted from now. For an every schedule it is the last run plus the
seconds; if that moment has already passed, it is one whole interval from now. No `missed` runs are recorded for the past.

## Pause and resume

A paused job has no open slot, so nothing is missed and no alert is sent. If it still
checks in, the run is recorded and the job stays paused.

Resuming opens a new slot in the same way as an edit, without `missed` runs for the time it
was paused.

## Delete

Deleting a job also deletes all its runs. It cannot be undone. Its check-in address then
answers `404`.

Editing, pausing and deleting send no alert.
