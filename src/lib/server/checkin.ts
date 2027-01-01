// SPDX-License-Identifier: AGPL-3.0-or-later

// A check-in (SPEC.md rule 1): one transaction on the locked job row.

import type pg from 'pg';
import type { QueueAlert } from './alerts.ts';
import { planCheckin } from './rules.ts';
import { keepOutput, type Output } from './run-output.ts';
import { alertRun, lastRun, lockJob, stateOf } from './store.ts';
import { withTransaction } from './tx.ts';

const KEY = /^[A-Za-z0-9_-]{22}$/;

export const validKey = (key: string) => KEY.test(key);

/** Whether a job has this key; asked before a body is read. */
export async function knownKey(pool: pg.Pool, key: string): Promise<boolean> {
  const { rowCount } = await pool.query('SELECT 1 FROM jobs WHERE checkin_key = $1', [key]);
  return rowCount === 1;
}

/** /start: the next check-in takes this moment as its start. False for an unknown key. */
export async function recordStart(pool: pg.Pool, key: string, t: Date): Promise<boolean> {
  const { rowCount } = await pool.query('UPDATE jobs SET started_at = $2 WHERE checkin_key = $1', [
    key,
    t
  ]);
  return rowCount === 1;
}

/** Records the check-in made at t. False for an unknown key. */
export async function recordCheckin(
  pool: pg.Pool,
  queue: QueueAlert,
  key: string,
  t: Date,
  result: { bad: boolean; exitCode: number | null; output?: Output | null }
): Promise<boolean> {
  return withTransaction(pool, async (c) => {
    const job = await lockJob(c, 'checkin_key', key);
    if (!job) return false;
    const last = await lastRun(c, job.id);
    const plan = planCheckin(stateOf(job), last, t, result.bad);
    let runId = last?.id;
    if (plan.row === 'last' && last) {
      await c.query(
        'UPDATE runs SET outcome = $2, started_at = $3, finished_at = $4, exit_code = $5 WHERE id = $1',
        [last.id, plan.outcome, plan.startedAt, t, result.exitCode]
      );
    } else {
      const { rows } = await c.query<{ id: number }>(
        `INSERT INTO runs (job_id, outcome, due_at, started_at, finished_at, exit_code)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [job.id, plan.outcome, plan.dueAt, plan.startedAt, t, result.exitCode]
      );
      runId = rows[0].id;
    }
    if (result.output && runId !== undefined) {
      await keepOutput(c, { id: runId, jobId: job.id, failed: result.bad }, result.output);
    }
    const alerting = await alertRun(c, queue, job, job.alerting, {
      outcome: plan.outcome,
      dueAt: plan.dueAt,
      at: t,
      exitCode: result.exitCode
    });
    // A newer run may have called /start while a slow POST body for this check-in was read.
    const nextStartedAt = job.started_at && job.started_at > t ? job.started_at : null;
    await c.query(
      'UPDATE jobs SET next_due_at = $2, alerting = $3, started_at = $4 WHERE id = $1',
      [job.id, plan.nextDueAt, alerting, nextStartedAt]
    );
    return true;
  });
}
