// SPDX-License-Identifier: AGPL-3.0-or-later

// Shared SQL of the check-in, the deadline pass and the editor: one job's row,
// locked, and recording a run with its alert.

import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Outcome, Schedule } from '../jobs/schema.ts';
import type { QueueAlert } from './alerts.ts';
import { alertFor, type JobState, type LastRun } from './rules.ts';

export interface JobRow {
  id: string;
  checkin_key: string;
  name: string;
  schedule: Schedule;
  grace_seconds: number;
  next_due_at: Date | null;
  started_at: Date | null;
  paused_at: Date | null;
  alerting: boolean;
  created_at: Date;
}

export const JOB_COLUMNS =
  'id, checkin_key, name, schedule, grace_seconds, next_due_at, started_at, paused_at, alerting, created_at';

export const stateOf = (j: JobRow): JobState => ({
  schedule: j.schedule,
  graceMs: j.grace_seconds * 1000,
  nextDueAt: j.next_due_at,
  startedAt: j.started_at,
  paused: j.paused_at !== null
});

/** The job, locked until the transaction ends. */
export async function lockJob(
  c: pg.PoolClient,
  by: 'id' | 'checkin_key',
  value: string
): Promise<JobRow | null> {
  const { rows } = await c.query<JobRow>(
    `SELECT ${JOB_COLUMNS} FROM jobs WHERE ${by} = $1 FOR UPDATE`,
    [value]
  );
  return rows[0] ?? null;
}

/** The job's newest run. */
export async function lastRun(
  c: pg.PoolClient,
  jobId: string
): Promise<(LastRun & { id: number; finishedAt: Date | null }) | null> {
  const { rows } = await c.query<{
    id: number;
    outcome: Outcome;
    due_at: Date | null;
    finished_at: Date | null;
  }>(
    'SELECT id, outcome, due_at, finished_at FROM runs WHERE job_id = $1 ORDER BY id DESC LIMIT 1',
    [jobId]
  );
  const r = rows[0];
  return r ? { id: r.id, outcome: r.outcome, dueAt: r.due_at, finishedAt: r.finished_at } : null;
}

/** The latest scheduled slot already recorded for the job, if any. */
export async function latestDueAt(c: pg.PoolClient, jobId: string): Promise<Date | null> {
  const { rows } = await c.query<{ due_at: Date | null }>(
    'SELECT max(due_at) AS due_at FROM runs WHERE job_id = $1 AND due_at IS NOT NULL',
    [jobId]
  );
  return rows[0]?.due_at ?? null;
}

/** Queues the alert a run causes, if any, and returns the job's new `alerting`. */
export async function alertRun(
  c: pg.PoolClient,
  queue: QueueAlert,
  job: JobRow,
  alerting: boolean,
  run: { outcome: Outcome; dueAt: Date | null; at: Date; exitCode: number | null }
): Promise<boolean> {
  const kind = alertFor(alerting, run.outcome);
  if (!kind) return alerting;
  const about = {
    id: randomUUID(),
    jobId: job.id,
    name: job.name,
    zone: job.schedule.kind === 'cron' ? job.schedule.tz : null
  };
  const at = run.at.toISOString();
  if (kind === 'missed') {
    const dueAt = (run.dueAt ?? run.at).toISOString();
    await queue?.(c, { ...about, kind, dueAt, graceSeconds: job.grace_seconds });
  } else if (kind === 'failed') {
    await queue?.(c, { ...about, kind, at, exitCode: run.exitCode });
  } else {
    await queue?.(c, { ...about, kind, at });
  }
  return kind !== 'recovered';
}
