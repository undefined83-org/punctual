// SPDX-License-Identifier: AGPL-3.0-or-later

// The pass that runs every minute (SPEC.md rules 2 and 3), and the daily prune.

import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { QueueAlert } from './alerts.ts';
import { log } from './log.ts';
import { closeSlots, outageBetween, type Outage } from './rules.ts';
import { alertRun, lockJob, stateOf } from './store.ts';
import { withTransaction } from './tx.ts';

interface StoredOutage {
  from: string;
  to: string;
}

const OUTAGE_KEEP_MARGIN_MS = 60_000;

function parseOutages(
  raw: StoredOutage[] | null | undefined,
  downFrom: Date | null | undefined,
  downTo: Date | null | undefined
): Outage[] {
  const out: Outage[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item?.from === 'string' && typeof item?.to === 'string') {
        out.push({ from: new Date(item.from), to: new Date(item.to) });
      }
    }
  }
  if (!out.length && downFrom && downTo) out.push({ from: downFrom, to: downTo });
  return out;
}

/** Marks this pass, and returns every own outage that can still touch an open slot. */
async function beat(pool: pg.Pool, queue: QueueAlert, now: Date): Promise<Outage[]> {
  return withTransaction(pool, async (c) => {
    const { rows } = await c.query<{
      at: Date;
      down_from: Date | null;
      down_to: Date | null;
      outages: StoredOutage[] | null;
    }>('SELECT at, down_from, down_to, outages FROM heartbeat FOR UPDATE');
    const old = rows[0];
    const outage = outageBetween(old?.at ?? null, now);
    const from = outage?.from ?? old?.down_from ?? null;
    const to = outage?.to ?? old?.down_to ?? null;
    const all = parseOutages(old?.outages, old?.down_from, old?.down_to);
    if (outage) all.push(outage);
    const oldest = await c.query<{ oldest: Date | null }>(
      'SELECT min(next_due_at) AS oldest FROM jobs WHERE next_due_at IS NOT NULL'
    );
    const floor = (oldest.rows[0].oldest ?? now).getTime() - OUTAGE_KEEP_MARGIN_MS;
    const kept = all.filter((o) => o.to.getTime() >= floor);
    const encoded = JSON.stringify(
      kept.map((o) => ({ from: o.from.toISOString(), to: o.to.toISOString() }))
    );
    await c.query(
      `INSERT INTO heartbeat (at, down_from, down_to, outages) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (one) DO UPDATE
         SET at = $1, down_from = $2, down_to = $3, outages = $4::jsonb`,
      [now, from, to, encoded]
    );
    if (outage) {
      const count = await c.query<{ n: number }>(
        `SELECT count(*) AS n FROM jobs
          WHERE next_due_at <= $1
            AND next_due_at + grace_seconds * interval '1 second' >= $2`,
        [now, outage.from]
      );
      const jobs = count.rows[0].n;
      log.warn({ from: outage.from, to: outage.to, jobs }, 'own_outage');
      if (jobs > 0) {
        await queue?.(c, {
          id: randomUUID(),
          kind: 'outage',
          from: outage.from.toISOString(),
          to: outage.to.toISOString(),
          jobs
        });
      }
    }
    return kept;
  });
}

async function closeJob(
  pool: pg.Pool,
  queue: QueueAlert,
  id: string,
  outages: readonly Outage[],
  now: Date
): Promise<number> {
  return withTransaction(pool, async (c) => {
    // A check-in may have answered the slot while this pass waited for the row.
    const job = await lockJob(c, 'id', id);
    if (!job) return 0;
    const { closed, nextDueAt } = closeSlots(stateOf(job), outages, now);
    if (!closed.length) return 0;
    await c.query(
      `INSERT INTO runs (job_id, outcome, due_at)
       SELECT $1, o, d FROM unnest($2::text[], $3::timestamptz[]) WITH ORDINALITY AS s (o, d, n) ORDER BY n`,
      [id, closed.map((s) => s.outcome), closed.map((s) => s.dueAt)]
    );
    let alerting = job.alerting;
    for (const s of closed) {
      const run = { outcome: s.outcome, dueAt: s.dueAt, at: now, exitCode: null };
      alerting = await alertRun(c, queue, job, alerting, run);
    }
    await c.query('UPDATE jobs SET next_due_at = $2, alerting = $3 WHERE id = $1', [
      id,
      nextDueAt,
      alerting
    ]);
    return closed.length;
  });
}

/** One pass at now. A job that fails does not stop the others; the pass then fails. */
export async function deadlinePass(
  pool: pg.Pool,
  queue: QueueAlert,
  now: Date
): Promise<{ closed: number }> {
  const outage = await beat(pool, queue, now);
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM jobs
      WHERE next_due_at < $1 AND next_due_at + grace_seconds * interval '1 second' < $1
      ORDER BY next_due_at`,
    [now]
  );
  let closed = 0;
  let failure: unknown = null;
  for (const { id } of rows) {
    try {
      closed += await closeJob(pool, queue, id, outage, now);
    } catch (err) {
      log.error({ err, job_id: id }, 'job_deadline_failed');
      failure = err;
    }
  }
  if (failure) throw failure;
  return { closed };
}

/** Deletes what is past its keeping time. */
export async function prune(pool: pg.Pool, now: Date): Promise<{ runs: number }> {
  const runs = await pool.query(
    "DELETE FROM runs WHERE at < $1::timestamptz - interval '400 days'",
    [now]
  );
  await pool.query("DELETE FROM alerts_sent WHERE sent_at < $1::timestamptz - interval '30 days'", [
    now
  ]);
  await pool.query(
    "DELETE FROM auth_session WHERE created_at < $1::timestamptz - interval '60 days'",
    [now]
  );
  await pool.query('DELETE FROM auth_login_state WHERE expires_at < $1', [now]);
  return { runs: runs.rowCount ?? 0 };
}
