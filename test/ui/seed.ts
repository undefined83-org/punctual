// SPDX-License-Identifier: AGPL-3.0-or-later

// Made-up jobs with 90 days of history around the current time: one missed, one late,
// one failed, one with an outage of our own, one that waits, one paused, the rest fine.

import type pg from 'pg';
import type { Schedule } from '../../src/lib/jobs/schema.ts';
import { duesAfter } from '../../src/lib/server/schedule.ts';

interface Seed {
  name: string;
  schedule: Schedule;
  grace: number;
  seconds?: number;
  /** How its newest due moments ended, newest last; everything before ran in time. */
  end?: ('ok' | 'late' | 'missed' | 'failed' | 'unknown' | 'open')[];
  /** Older bad runs, as every how many runs. */
  bad?: number;
  paused?: boolean;
  fresh?: boolean;
}

const DAY = 24 * 3_600_000;
/** No job may come due while the tests run: it would turn late and move up the list. */
const TEST_RUN = 15 * 60_000;
const daily = (time: string): Schedule => {
  const [hour, minute] = time.split(':').map(Number);
  return { kind: 'cron', expr: `${minute} ${hour} * * *`, tz: 'UTC' };
};

function seeds(now: Date): Seed[] {
  const tenAgo = new Date(now.getTime() - 10 * 60_000).getUTCMinutes();
  const fiveAgo = new Date(now.getTime() - 5 * 3_600_000);
  const early = `${fiveAgo.getUTCHours()}:${fiveAgo.getUTCMinutes()}`;
  return [
    {
      name: 'Photo backup',
      schedule: daily(early),
      grace: 1800,
      seconds: 1080,
      end: ['missed'],
      bad: 23
    },
    {
      name: 'Search index refresh',
      schedule: { kind: 'cron', expr: `${tenAgo} * * * *`, tz: 'UTC' },
      grace: 1200,
      seconds: 48,
      end: ['open'],
      bad: 400
    },
    {
      name: 'Price refresh',
      schedule: { kind: 'cron', expr: '15 */3 * * *', tz: 'UTC' },
      grace: 1800,
      seconds: 360,
      end: ['ok', 'late', 'ok', 'unknown', 'ok'],
      bad: 90
    },
    { name: 'Database backup', schedule: daily('02:00'), grace: 1800, seconds: 240, bad: 41 },
    { name: 'Queue check', schedule: { kind: 'cron', expr: '*/5 * * * *', tz: 'UTC' }, grace: 300 },
    { name: 'Certificate renewal', schedule: daily('05:00'), grace: 3600, seconds: 3 },
    {
      name: 'Image scan',
      schedule: { kind: 'cron', expr: '0 6 * * 0', tz: 'UTC' },
      grace: 7200,
      seconds: 660
    },
    {
      name: 'Invoice export with a long name that has to wrap on a phone',
      schedule: { kind: 'cron', expr: '0 8 1 * *', tz: 'UTC' },
      grace: 21_600,
      end: ['failed']
    },
    { name: 'Log cleanup', schedule: daily('04:00'), grace: 3600, seconds: 22, paused: true },
    { name: 'Report mail', schedule: daily('07:30'), grace: 3600, fresh: true }
  ];
}

async function put(pool: pg.Pool, s: Seed, i: number, now: Date) {
  const dues: Date[] = [];
  let next: Date | null = null;
  for (const due of duesAfter(s.schedule, new Date(now.getTime() - 90 * DAY))) {
    if (due <= now) {
      dues.push(due);
    } else if (due.getTime() > now.getTime() + TEST_RUN) {
      next = due;
      break;
    }
  }
  const ends = s.end ?? [];
  const outcomes = dues.map((_, n) => {
    const fromEnd = dues.length - n;
    if (fromEnd <= ends.length) return ends[ends.length - fromEnd];
    if (s.bad && n % s.bad === s.bad - 1) return n % 2 ? 'missed' : 'late';
    return 'ok';
  });
  if (outcomes.at(-1) === 'open') next = dues[dues.length - 1];
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO jobs (checkin_key, name, schedule, grace_seconds, next_due_at, paused_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      `seed-key-${i}`.padEnd(22, '0'),
      s.name,
      JSON.stringify(s.schedule),
      s.grace,
      s.paused || s.fresh ? null : next,
      s.paused ? now : null,
      new Date(now.getTime() - 90 * DAY - i * 1000)
    ]
  );
  if (s.fresh) return;
  const runs = dues.flatMap((due, n) => {
    const outcome = outcomes[n];
    if (outcome === 'open') return [];
    const took = s.seconds && Math.round(s.seconds * (1 + Math.sin(n * 2.4) * 0.3));
    const began = due.getTime() + 2000 + (outcome === 'late' ? s.grace * 1500 : 0);
    const none = outcome === 'missed' || outcome === 'unknown';
    return {
      outcome,
      due_at: due,
      started_at: none || !took ? null : new Date(began),
      finished_at: none ? null : new Date(began + (took ?? 0) * 1000),
      exit_code: outcome === 'failed' ? 2 : null
    };
  });
  await pool.query(
    `INSERT INTO runs (job_id, outcome, due_at, started_at, finished_at, exit_code)
     SELECT $1, outcome, due_at, started_at, finished_at, exit_code
       FROM jsonb_to_recordset($2::jsonb) AS r(outcome text, due_at timestamptz,
            started_at timestamptz, finished_at timestamptz, exit_code smallint)
      ORDER BY due_at`,
    [rows[0].id, JSON.stringify(runs)]
  );
}

export async function seed(pool: pg.Pool, now = new Date()) {
  for (const [i, s] of seeds(now).entries()) await put(pool, s, i, now);
}

/** What the failed run and the newest good ones printed. */
export async function seedOutputs(pool: pg.Pool) {
  const failed = [
    'invoice-export 2.4.1',
    'Reading 1,284 invoices for November',
    'Connecting to postgres://export:[redacted]@db.internal:5432/shop',
    'Writing /srv/export/2026-11.csv',
    'Error: ENOSPC: no space left on device, write',
    '    at writeAll (file:///app/export.js:88:11)',
    'Export stopped after 911 of 1,284 invoices'
  ].join('\n');
  await pool.query(
    `INSERT INTO run_output (run_id, job_id, failed, output, cut)
     SELECT r.id, r.job_id, r.outcome = 'failed',
            CASE WHEN r.outcome = 'failed' THEN $1 ELSE 'Export finished: 1,190 invoices' END, false
       FROM runs r JOIN jobs j ON j.id = r.job_id
      WHERE j.name LIKE 'Invoice export%' AND r.finished_at IS NOT NULL`,
    [failed]
  );
}
