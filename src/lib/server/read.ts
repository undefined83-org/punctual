// SPDX-License-Identifier: AGPL-3.0-or-later

// The job list and a job's runs as the REST contract shapes them. The list takes
// three queries whatever the number of jobs.

import type pg from 'pg';
import {
  DAYS,
  PAGE,
  type Day,
  type Job,
  type ListedRun,
  type Outcome,
  type Run,
  type Status
} from '../jobs/schema.ts';
import { statusOf } from './rules.ts';
import { upcoming } from './schedule.ts';
import { JOB_COLUMNS, type JobRow } from './store.ts';

interface RunRow {
  id: number;
  job_id: string;
  outcome: Outcome;
  due_at: Date | null;
  started_at: Date | null;
  finished_at: Date | null;
  exit_code: number | null;
}

const RUN_COLUMNS = 'id, job_id, outcome, due_at, started_at, finished_at, exit_code';

const runOut = (r: RunRow): Run => ({
  id: String(r.id),
  outcome: r.outcome,
  due_at: r.due_at?.toISOString() ?? null,
  started_at: r.started_at?.toISOString() ?? null,
  finished_at: r.finished_at?.toISOString() ?? null,
  exit_code: r.exit_code
});

export interface ReadOptions {
  /** IANA zone the days are counted in. */
  zone: string;
  publicUrl: string;
  now: Date;
  /** Only this job. */
  id?: string;
}

/** Jobs, newest first. */
export async function readJobs(pool: pg.Pool, o: ReadOptions): Promise<Job[]> {
  const { rows: jobs } = await pool.query<
    JobRow & { last_run: number | null; answered: Outcome | null }
  >(
    `SELECT ${JOB_COLUMNS},
            (SELECT id FROM runs WHERE job_id = jobs.id AND outcome <> 'unknown'
              ORDER BY id DESC LIMIT 1) AS last_run,
            (SELECT outcome FROM runs WHERE job_id = jobs.id AND outcome <> 'unknown'
              ORDER BY id DESC LIMIT 1) AS answered
       FROM jobs WHERE $1::uuid IS NULL OR id = $1
      ORDER BY created_at DESC, id`,
    [o.id ?? null]
  );
  if (!jobs.length) return [];
  const ids = jobs.map((j) => j.id);
  const lastIds = jobs.flatMap((j) => (j.last_run === null ? [] : [j.last_run]));
  const [recent, days] = await Promise.all([
    pool.query<RunRow>(
      `SELECT * FROM (
         SELECT DISTINCT ON (job_id, outcome, date_bin('15 minutes', at, 'epoch')) ${RUN_COLUMNS}, at
           FROM runs WHERE job_id = ANY ($1::uuid[]) AND at >= $2::timestamptz - interval '7 days'
          ORDER BY job_id, outcome, date_bin('15 minutes', at, 'epoch'), at DESC, id DESC) thinned
       UNION
       SELECT ${RUN_COLUMNS}, at FROM runs WHERE id = ANY ($3::bigint[])
       ORDER BY at DESC, id DESC`,
      [ids, o.now, lastIds]
    ),
    pool.query<Day & { job_id: string }>(
      `SELECT job_id, to_char(at AT TIME ZONE $2, 'YYYY-MM-DD') AS date,
              count(*) FILTER (WHERE outcome = 'ok') AS ok,
              count(*) FILTER (WHERE outcome = 'late') AS late,
              count(*) FILTER (WHERE outcome = 'missed') AS missed,
              count(*) FILTER (WHERE outcome = 'failed') AS failed,
              count(*) FILTER (WHERE outcome = 'unknown') AS unknown
         FROM runs
        WHERE job_id = ANY ($1::uuid[])
          AND at >= $3::timestamptz - interval '92 days'
          AND (at AT TIME ZONE $2)::date >= ($3::timestamptz AT TIME ZONE $2)::date - $4::int
        GROUP BY 1, 2 ORDER BY 2`,
      [ids, o.zone, o.now, DAYS - 1]
    )
  ]);

  const runsBy = Map.groupBy(recent.rows, (r) => r.job_id);
  const daysBy = Map.groupBy(days.rows, (d) => d.job_id);
  const weekAgo = o.now.getTime() - 604_800_000;
  return jobs.map((j) => {
    const mine = runsBy.get(j.id) ?? [];
    const last = mine.find((r) => r.id === j.last_run);
    return {
      id: j.id,
      name: j.name,
      schedule: j.schedule,
      grace_seconds: j.grace_seconds,
      status: statusOf(
        { nextDueAt: j.next_due_at, paused: j.paused_at !== null },
        j.answered,
        o.now
      ),
      created_at: j.created_at.toISOString(),
      next_due_at: j.next_due_at?.toISOString() ?? null,
      upcoming: upcoming(j.schedule, j.next_due_at, o.now).map((d) => d.toISOString()),
      runs: mine
        .filter((r) => (r.due_at ?? r.finished_at ?? o.now).getTime() >= weekAgo)
        .map(runOut),
      last_run: last ? runOut(last) : null,
      days: (daysBy.get(j.id) ?? []).map(({ job_id: _, ...d }) => d),
      checkin_url: `${o.publicUrl}/in/${j.checkin_key}`,
      health_url: `${o.publicUrl}/health/${j.id}`
    };
  });
}

/** A job's status alone; null for an unknown job. */
export async function readStatus(pool: pg.Pool, id: string, now: Date): Promise<Status | null> {
  const { rows } = await pool.query<{
    next_due_at: Date | null;
    paused: boolean;
    answered: Outcome | null;
  }>(
    `SELECT next_due_at, paused_at IS NOT NULL AS paused,
            (SELECT outcome FROM runs WHERE job_id = jobs.id AND outcome <> 'unknown'
              ORDER BY id DESC LIMIT 1) AS answered
       FROM jobs WHERE id = $1`,
    [id]
  );
  if (!rows.length) return null;
  const [j] = rows;
  return statusOf({ nextDueAt: j.next_due_at, paused: j.paused }, j.answered, now);
}

/**
 * A page of a job's runs, newest first, older than `before`; with `find`, only runs whose
 * output contains it in any letter case. Null for an unknown job.
 */
export async function readRuns(
  pool: pg.Pool,
  id: string,
  o: { before: number | null; bad: boolean; find?: string }
): Promise<{ runs: ListedRun[]; next: string | null } | null> {
  const { rows } = await pool.query<RunRow & { has_output: boolean }>(
    `SELECT ${RUN_COLUMNS}, EXISTS (SELECT 1 FROM run_output WHERE run_id = runs.id) AS has_output
       FROM runs
      WHERE job_id = $1 AND ($2::bigint IS NULL OR id < $2)
        AND (NOT $3 OR outcome IN ('missed', 'late', 'failed'))
        AND ($4::text IS NULL OR id IN (
              SELECT run_id FROM run_output
               WHERE job_id = $1 AND strpos(lower(output), lower($4)) > 0))
      ORDER BY id DESC LIMIT ${PAGE + 1}`,
    [id, o.before, o.bad, o.find ?? null]
  );
  if (!rows.length) {
    const { rowCount } = await pool.query('SELECT 1 FROM jobs WHERE id = $1', [id]);
    if (!rowCount) return null;
  }
  const page = rows.slice(0, PAGE);
  return {
    runs: page.map((r) => ({ ...runOut(r), has_output: r.has_output })),
    next: rows.length > PAGE ? String(page[PAGE - 1].id) : null
  };
}
