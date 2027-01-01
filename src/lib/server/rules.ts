// SPDX-License-Identifier: AGPL-3.0-or-later

// The rules of SPEC.md as plain functions: what a check-in means, which slots
// have run out, what status a job has and when the phone rings. No SQL, no clock.

import type { Outcome, Schedule, Status } from '../jobs/schema.ts';
import { duesAfter, nextDue } from './schedule.ts';

/** A check-in this long before the due moment still answers it. */
const EARLY_MS = 60_000;
/** A /start older than this belongs to no run. */
const START_MS = 604_800_000;
/** Slots closed per job in one pass; the next pass goes on. */
export const MAX_SLOTS = 500;
/** A longer time between two passes is our own outage. */
export const OUTAGE_MS = 5 * 60_000;

export interface JobState {
  schedule: Schedule;
  graceMs: number;
  /** The open slot; null for a new or a paused job. */
  nextDueAt: Date | null;
  startedAt: Date | null;
  paused: boolean;
}

export interface LastRun {
  outcome: Outcome;
  dueAt: Date | null;
}

export interface CheckinPlan {
  outcome: 'ok' | 'late' | 'failed';
  /** 'last': the newest, missed run turns into this one. */
  row: 'new' | 'last';
  dueAt: Date | null;
  startedAt: Date | null;
  nextDueAt: Date | null;
}

const deadline = (due: Date, graceMs: number) => due.getTime() + graceMs;

/** Rule 1: what a check-in at t records and which slot opens next. */
export function planCheckin(
  job: JobState,
  last: LastRun | null,
  t: Date,
  bad: boolean
): CheckinPlan {
  const started = job.startedAt;
  const startedAt =
    started && started <= t && t.getTime() - started.getTime() <= START_MS ? started : null;
  const next = (from: Date) => (job.paused ? null : nextDue(job.schedule, from));
  const open = job.nextDueAt;

  if (open && open.getTime() - EARLY_MS <= t.getTime()) {
    const late = t.getTime() > deadline(open, job.graceMs);
    return {
      outcome: bad ? 'failed' : late ? 'late' : 'ok',
      row: 'new',
      dueAt: open,
      startedAt,
      // An interval counts from the check-in; a cron slot answered early must not open again.
      nextDueAt: next(job.schedule.kind === 'every' || t > open ? t : open)
    };
  }
  // An interval always counts from the newest check-in; a cron slot ahead stays open.
  const candidate = next(t);
  const nextDueAt = job.paused
    ? null
    : open && (job.schedule.kind === 'cron' || (candidate && open > candidate))
      ? open
      : candidate;
  if (last?.outcome === 'missed') {
    return {
      outcome: bad ? 'failed' : 'late',
      row: 'last',
      dueAt: last.dueAt,
      startedAt,
      nextDueAt
    };
  }
  return { outcome: bad ? 'failed' : 'ok', row: 'new', dueAt: null, startedAt, nextDueAt };
}

export interface Outage {
  from: Date;
  to: Date;
}

export interface ClosedSlot {
  dueAt: Date;
  outcome: 'missed' | 'unknown';
}

/** Rules 2 and 3: the slots whose deadline has passed, oldest first, and the slot that opens. */
export function closeSlots(
  job: Pick<JobState, 'schedule' | 'graceMs' | 'nextDueAt'>,
  outage: Outage | readonly Outage[] | null,
  now: Date
): { closed: ClosedSlot[]; nextDueAt: Date | null } {
  const outages = !outage ? [] : Array.isArray(outage) ? outage : [outage];
  const closed: ClosedSlot[] = [];
  let due = job.nextDueAt;
  const later = due && duesAfter(job.schedule, due);
  while (due && later && deadline(due, job.graceMs) < now.getTime() && closed.length < MAX_SLOTS) {
    // Nobody listened for part of this slot, so the check-in may have come.
    const end = deadline(due, job.graceMs);
    const current = due;
    const deaf = outages.some((o) => current <= o.to && end >= o.from.getTime());
    closed.push({ dueAt: due, outcome: deaf ? 'unknown' : 'missed' });
    due = later.next().value;
  }
  return { closed, nextDueAt: due };
}

/** Our own outage, seen by the pass at now after the pass at last. */
export function outageBetween(last: Date | null, now: Date): Outage | null {
  return last && now.getTime() - last.getTime() > OUTAGE_MS ? { from: last, to: now } : null;
}

/** Rule 4. answered is the newest run that is not unknown. */
export function statusOf(
  job: Pick<JobState, 'nextDueAt' | 'paused'>,
  answered: Outcome | null,
  now: Date
): Status {
  if (job.paused) return 'paused';
  if (answered === null) return 'new';
  if (answered === 'failed' || answered === 'missed') return answered;
  return job.nextDueAt && now > job.nextDueAt ? 'late' : 'ok';
}

/** Rule 5: the alert a run causes, given whether the last alert was about an open problem. */
export function alertFor(
  alerting: boolean,
  outcome: Outcome
): 'missed' | 'failed' | 'recovered' | null {
  if (outcome === 'missed' || outcome === 'failed') return alerting ? null : outcome;
  if (outcome === 'unknown') return null;
  return alerting ? 'recovered' : null;
}

/** Rule 6: the slot that opens when a schedule changes or a job resumes. */
export function reopen(
  schedule: Schedule,
  last: { finishedAt: Date | null; dueAt: Date | null } | null,
  now: Date,
  latestDue: Date | null = null
): Date | null {
  if (!last) return null; // still waiting for its first check-in
  // A slot answered up to a minute early does not open a second time, even after an extra run.
  let floor = now;
  if (last.dueAt && last.dueAt > floor) floor = last.dueAt;
  if (latestDue && latestDue > floor) floor = latestDue;
  if (schedule.kind === 'cron') return nextDue(schedule, floor);
  const due = nextDue(schedule, last.finishedAt ?? now);
  return due > floor ? due : nextDue(schedule, floor);
}
