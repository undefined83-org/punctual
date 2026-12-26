// SPDX-License-Identifier: AGPL-3.0-or-later

// Adding, changing and deleting jobs (SPEC.md rule 6).

import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import type { JobInput, JobPatch, Schedule } from '../jobs/schema.ts';
import { reopen } from './rules.ts';
import { lastRun, latestDueAt, lockJob } from './store.ts';
import { withTransaction } from './tx.ts';

/** Structural equality: jsonb reorders object keys, so JSON.stringify comparison mismatches cron schedules. */
export function sameSchedule(a: Schedule, b: Schedule): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'every' && b.kind === 'every') return a.seconds === b.seconds;
  return a.kind === 'cron' && b.kind === 'cron' && a.expr === b.expr && a.tz === b.tz;
}

export async function addJob(pool: pg.Pool, input: JobInput): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO jobs (checkin_key, name, schedule, grace_seconds)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [
      randomBytes(16).toString('base64url'),
      input.name,
      JSON.stringify(input.schedule),
      input.grace_seconds
    ]
  );
  return rows[0].id;
}

/** False for an unknown job. */
export async function changeJob(
  pool: pg.Pool,
  id: string,
  patch: JobPatch,
  now: Date
): Promise<boolean> {
  return withTransaction(pool, async (c) => {
    const job = await lockJob(c, 'id', id);
    if (!job) return false;
    const schedule = patch.schedule ?? job.schedule;
    const wasPaused = job.paused_at !== null;
    const paused = patch.paused ?? wasPaused;
    let next = job.next_due_at;
    if (paused) next = null;
    else if (wasPaused || !sameSchedule(schedule, job.schedule)) {
      const last = await lastRun(c, id);
      const latestDue = last ? await latestDueAt(c, id) : null;
      next = reopen(schedule, last, now, latestDue);
    }
    await c.query(
      `UPDATE jobs SET name = $2, schedule = $3, grace_seconds = $4, next_due_at = $5,
              paused_at = $6, updated_at = $7 WHERE id = $1`,
      [
        id,
        patch.name ?? job.name,
        JSON.stringify(schedule),
        patch.grace_seconds ?? job.grace_seconds,
        next,
        paused ? (job.paused_at ?? now) : null,
        now
      ]
    );
    return true;
  });
}

/** False for an unknown job. Its runs go with it. */
export async function deleteJob(pool: pg.Pool, id: string): Promise<boolean> {
  const { rowCount } = await pool.query('DELETE FROM jobs WHERE id = $1', [id]);
  return rowCount === 1;
}
