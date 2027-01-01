// SPDX-License-Identifier: AGPL-3.0-or-later

// Check-ins, the deadline pass and edits against real Postgres. Every moment is given.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Schedule } from '../../src/lib/jobs/schema.ts';
import {
  deliver,
  type Alert,
  type AlertChannel,
  type QueueAlert
} from '../../src/lib/server/alerts.ts';
import { recordCheckin, recordStart } from '../../src/lib/server/checkin.ts';
import { deadlinePass, prune } from '../../src/lib/server/deadlines.ts';
import { addJob, changeJob } from '../../src/lib/server/edit.ts';
import { readJobs, readRuns } from '../../src/lib/server/read.ts';
import { spin, type Postgres } from './fixtures/postgres.ts';

const DAILY: Schedule = { kind: 'cron', expr: '0 3 * * *', tz: 'UTC' };
const at = (day: number, time: string) => new Date(`2026-12-${day}T${time}Z`);
const OK = { bad: false, exitCode: null };

let pg: Postgres;
let alerts: Alert[] = [];
const queue: QueueAlert = async (_, alert) => {
  alerts.push(alert);
};
beforeAll(async () => {
  pg = await spin();
});
afterAll(() => pg?.pool.end());
beforeEach(async () => {
  alerts = [];
  await pg.pool.query('TRUNCATE jobs, runs, run_output, heartbeat, alerts_sent');
});

async function add(schedule: Schedule = DAILY, first: Date | null = at(20, '03:00:10')) {
  const id = await addJob(pg.pool, { name: 'Backup', schedule, grace_seconds: 1800 });
  const { rows } = await pg.pool.query<{ checkin_key: string }>(
    'SELECT checkin_key FROM jobs WHERE id = $1',
    [id]
  );
  const key = rows[0].checkin_key;
  if (first) await recordCheckin(pg.pool, queue, key, first, OK);
  return { id, key };
}
const pass = (now: Date) => deadlinePass(pg.pool, queue, now);
const read = async (id: string, now: Date, zone = 'UTC') =>
  (await readJobs(pg.pool, { id, now, zone, publicUrl: 'https://p.example' }))[0];
const outcomes = async (id: string) =>
  (await readRuns(pg.pool, id, { before: null, bad: false }))?.runs.map((r) => r.outcome);

describe('slots', () => {
  it('goes from new to missed to running again, with one alert each way', async () => {
    const { id, key } = await add(DAILY, null);
    expect(await read(id, at(20, '02:00:00'))).toMatchObject({ status: 'new', next_due_at: null });
    await recordCheckin(pg.pool, queue, key, at(20, '03:00:10'), OK);
    await pass(at(21, '03:29:00'));
    expect((await read(id, at(21, '03:29:00'))).status).toBe('late');
    expect(alerts).toEqual([]);
    await pg.pool.query('UPDATE heartbeat SET at = $1', [at(21, '03:30:00')]);
    await pass(at(21, '03:31:00'));
    await pass(at(21, '03:32:00'));
    expect((await read(id, at(21, '03:32:00'))).status).toBe('missed');
    expect(alerts).toMatchObject([
      { kind: 'missed', jobId: id, dueAt: '2026-12-21T03:00:00.000Z' }
    ]);

    await recordCheckin(pg.pool, queue, key, at(21, '04:00:00'), OK);
    const job = await read(id, at(21, '04:00:01'));
    expect(job).toMatchObject({ status: 'ok', next_due_at: '2026-12-22T03:00:00.000Z' });
    expect(job.last_run).toMatchObject({
      outcome: 'late',
      finished_at: '2026-12-21T04:00:00.000Z'
    });
    expect(await outcomes(id)).toEqual(['late', 'ok']);
    expect(alerts.map((a) => a.kind)).toEqual(['missed', 'recovered']);
  });

  it('lets a check-in and the pass answer a slot once, whoever comes first', async () => {
    const pairs = await Promise.all(Array.from({ length: 12 }, () => add()));
    await pass(at(21, '03:30:00'));
    await pg.pool.query('UPDATE jobs SET next_due_at = $1', [at(21, '03:00:00')]);
    const now = at(21, '03:31:00');
    await Promise.all([
      pass(now),
      ...pairs.map(({ key }) => recordCheckin(pg.pool, queue, key, now, OK))
    ]);
    for (const { id } of pairs) {
      expect(await outcomes(id)).toEqual(['late', 'ok']);
      expect((await read(id, now)).next_due_at).toBe('2026-12-22T03:00:00.000Z');
    }
  });

  it('records what was due in our own outage as unknown, with one alert about it', async () => {
    const { id } = await add();
    await pass(at(21, '02:50:00'));
    await pass(at(21, '03:20:00'));
    await pass(at(21, '03:21:00'));
    await pg.pool.query('UPDATE heartbeat SET at = $1', [at(21, '03:30:30')]);
    await pass(at(21, '03:31:00'));
    expect(await outcomes(id)).toEqual(['unknown', 'ok']);
    // The status and its time come from the same run, never from the unknown one.
    expect((await read(id, at(21, '12:00:00'))).last_run?.outcome).toBe('ok');
    expect((await read(id, at(21, '03:31:00'))).status).toBe('ok');
    expect(alerts).toMatchObject([{ kind: 'outage', jobs: 1, from: '2026-12-21T02:50:00.000Z' }]);
  });

  it('takes the start time, the exit code and a failure', async () => {
    const { id, key } = await add();
    await recordStart(pg.pool, key, at(21, '03:00:05'));
    await recordCheckin(pg.pool, queue, key, at(21, '03:04:00'), { bad: true, exitCode: 2 });
    const job = await read(id, at(21, '03:05:00'));
    expect(job.status).toBe('failed');
    expect(job.last_run).toMatchObject({ exit_code: 2, started_at: '2026-12-21T03:00:05.000Z' });
    expect(alerts).toMatchObject([{ kind: 'failed', exitCode: 2 }]);
  });

  it('writes neither the run nor the alert when the alert cannot be queued', async () => {
    const { id, key } = await add();
    const broken: QueueAlert = async () => {
      throw new Error('queue down');
    };
    const failed = recordCheckin(pg.pool, broken, key, at(21, '03:04:00'), {
      bad: true,
      exitCode: 1
    });
    await expect(failed).rejects.toThrow('queue down');
    expect(await outcomes(id)).toEqual(['ok']);
  });

  it('records nothing for the time a job was paused, and sends nothing', async () => {
    const { id, key } = await add();
    await changeJob(pg.pool, id, { paused: true }, at(20, '12:00:00'));
    await pass(at(23, '12:00:00'));
    await recordCheckin(pg.pool, queue, key, at(23, '12:01:00'), OK);
    expect(await read(id, at(23, '12:02:00'))).toMatchObject({
      status: 'paused',
      next_due_at: null
    });
    await changeJob(pg.pool, id, { paused: false }, at(23, '12:03:00'));
    expect((await read(id, at(23, '12:04:00'))).next_due_at).toBe('2026-12-24T03:00:00.000Z');
    await changeJob(pg.pool, id, { name: 'Copy', grace_seconds: 60 }, at(23, '12:05:00'));
    expect(await read(id, at(23, '12:06:00'))).toMatchObject({ name: 'Copy', grace_seconds: 60 });
    expect(await outcomes(id)).toEqual(['ok', 'ok']);
    expect(alerts).toEqual([]);
  });

  it('preserves an overdue cron slot when renaming or changing grace with the same schedule', async () => {
    const { id } = await add(DAILY, at(20, '03:00:10'));
    // At 03:15 on 21 Dec the 03:00 slot is open and late (within 30 min grace).
    await changeJob(
      pg.pool,
      id,
      { name: 'Renamed', schedule: DAILY, grace_seconds: 1800 },
      at(21, '03:15:00')
    );
    const job = await read(id, at(21, '03:15:01'));
    expect(job.name).toBe('Renamed');
    expect(job.status).toBe('late');
    expect(job.next_due_at).toBe('2026-12-21T03:00:00.000Z');
  });

  it('does not reopen an already-answered early slot after an extra check-in and resume', async () => {
    const { id, key } = await add(DAILY, at(20, '03:00:10'));
    // Answer 21 Dec 03:00 thirty seconds early, then send a manual check-in five seconds later.
    await recordCheckin(pg.pool, queue, key, at(21, '02:59:30'), OK);
    await recordCheckin(pg.pool, queue, key, at(21, '02:59:35'), OK);
    await changeJob(pg.pool, id, { paused: true }, at(21, '02:59:38'));
    await changeJob(pg.pool, id, { paused: false }, at(21, '02:59:40'));
    expect((await read(id, at(21, '02:59:41'))).next_due_at).toBe('2026-12-22T03:00:00.000Z');
    // The 21 Dec 03:31 deadline pass must not hit a 23505 duplicate slot violation.
    await pass(at(21, '03:31:00'));
    expect(await outcomes(id)).toEqual(['ok', 'ok', 'ok']);
  });

  it('counts only jobs whose grace window overlapped our outage', async () => {
    // Job A expired at 01:30 (before the 02:50..03:20 outage); Job B's 03:00 slot overlaps it.
    const a = await add({ kind: 'cron', expr: '0 1 * * *', tz: 'UTC' }, at(20, '01:00:10'));
    const b = await add(DAILY, at(20, '03:00:10'));
    await pg.pool.query('INSERT INTO heartbeat (at) VALUES ($1)', [at(21, '02:50:00')]);
    await pass(at(21, '03:20:00'));
    expect(alerts.filter((x) => x.kind === 'outage')).toMatchObject([
      { kind: 'outage', jobs: 1, from: '2026-12-21T02:50:00.000Z' }
    ]);
    // Job A's pre-outage slot is closed as missed, not unknown.
    expect(await outcomes(a.id)).toEqual(['missed', 'ok']);
    expect((await read(b.id, at(21, '03:20:01'))).status).toBe('late');
  });

  it('marks slots from an earlier outage unknown even after a second outage follows', async () => {
    // 5-minute job: a 48h outage (576 slots) exceeds MAX_SLOTS=500, so pass 1 leaves 75 slots open.
    const fiveMin: Schedule = { kind: 'cron', expr: '*/5 * * * *', tz: 'UTC' };
    const id = await addJob(pg.pool, { name: 'Frequent', schedule: fiveMin, grace_seconds: 60 });
    const { rows } = await pg.pool.query<{ checkin_key: string }>(
      'SELECT checkin_key FROM jobs WHERE id = $1',
      [id]
    );
    await recordCheckin(pg.pool, queue, rows[0].checkin_key, at(20, '00:00:00'), OK);
    await pass(at(20, '00:00:00'));
    // Outage 1: 20 Dec 00:00 .. 22 Dec 00:00. Closes first 500 slots as unknown.
    await pass(at(22, '00:00:00'));
    // Outage 2: 22 Dec 00:00 .. 22 Dec 00:10. Closes the remaining slots from outage 1.
    await pass(at(22, '00:10:00'));
    const { rows: bad } = await pg.pool.query<{ outcome: string; n: number }>(
      'SELECT outcome, count(*)::int AS n FROM runs WHERE job_id = $1 GROUP BY 1 ORDER BY 1',
      [id]
    );
    expect(bad).toEqual([
      { outcome: 'ok', n: 1 },
      { outcome: 'unknown', n: 577 }
    ]);
    expect(alerts.filter((a) => a.kind === 'missed')).toEqual([]);
  });
});

describe('reading', () => {
  it('counts calendar days in the asked zone and keeps the last run of an old job', async () => {
    // 20 December 03:00 UTC is still the 19th in New York.
    const { id } = await add();
    const now = new Date('2027-01-05T12:00:00Z');
    const job = await read(id, now, 'America/New_York');
    expect(job.days).toEqual([
      { date: '2026-12-19', ok: 1, late: 0, missed: 0, failed: 0, unknown: 0 }
    ]);
    expect(job.runs).toEqual([]);
    expect(job.last_run?.finished_at).toBe('2026-12-20T03:00:10.000Z');
  });

  it('includes runs from the first midnight hour on a fall-back DST day at the 90-day edge', async () => {
    // 2026-11-01 in America/Havana falls back at 01:00 -> 00:00 (04:30Z is 00:30 CDT, first midnight hour).
    const { id } = await add(DAILY, new Date('2026-11-01T04:30:00Z'));
    // 2027-01-29 - 89 days = 2026-11-01 (oldest calendar day of the 90-day history).
    const job = await read(id, new Date('2027-01-29T12:00:00Z'), 'America/Havana');
    expect(job.days).toEqual([
      { date: '2026-11-01', ok: 1, late: 0, missed: 0, failed: 0, unknown: 0 }
    ]);
  });

  it('pages runs newest first and filters the problems', async () => {
    const { id } = await add(DAILY, null);
    await pg.pool.query(
      `INSERT INTO runs (job_id, outcome, due_at, finished_at)
       SELECT $1, CASE WHEN n % 10 = 0 THEN 'failed' ELSE 'ok' END, t, t
         FROM generate_series(1, 70) n, LATERAL (SELECT '2026-10-01'::timestamptz + n * interval '1 day') s (t)`,
      [id]
    );
    const page = (before: string | null, bad = false) =>
      readRuns(pg.pool, id, { before: before === null ? null : Number(before), bad });
    const one = await page(null);
    const two = await page(one?.next ?? '');
    const three = await page(two?.next ?? '');
    expect([one?.runs.length, two?.runs.length, three?.runs.length]).toEqual([30, 30, 10]);
    expect(three?.next).toBeNull();
    expect((await page(null, true))?.runs).toHaveLength(7);
  });

  it('prunes runs after 400 days', async () => {
    const { id } = await add();
    expect(await prune(pg.pool, new Date('2028-01-20T00:00:00Z'))).toEqual({ runs: 0 });
    expect(await prune(pg.pool, new Date('2028-01-25T00:00:00Z'))).toEqual({ runs: 1 });
    expect(await outcomes(id)).toEqual([]);
  });

  it('delivers an alert only once when two workers process the same message concurrently', async () => {
    let sends = 0;
    const channel: AlertChannel = {
      name: 'ntfy',
      async send() {
        sends++;
        await new Promise((r) => setTimeout(r, 60));
      }
    };
    const msg = {
      id: '3f0e8f6e-5f0a-4c39-9a57-0f4a51d6a099',
      kind: 'test' as const,
      title: 'Test',
      message: 'Test',
      link: 'https://p.example/'
    };
    const results = await Promise.all([
      deliver(pg.pool, channel, msg),
      deliver(pg.pool, channel, msg)
    ]);
    expect(sends).toBe(1);
    expect(results.sort()).toEqual(['already_sent', 'sent']);

    // A failed send must not block or suppress a subsequent retry.
    let attempt = 0;
    const flaky: AlertChannel = {
      name: 'ntfy',
      async send() {
        attempt++;
        if (attempt === 1) throw new Error('temporary failure');
      }
    };
    const retryMsg = { ...msg, id: '3f0e8f6e-5f0a-4c39-9a57-0f4a51d6a098' };
    await expect(deliver(pg.pool, flaky, retryMsg)).rejects.toThrow('temporary failure');
    await expect(deliver(pg.pool, flaky, retryMsg)).resolves.toBe('sent');
    expect(attempt).toBe(2);
  });
});
