// SPDX-License-Identifier: AGPL-3.0-or-later

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ApiHttpError, errorCode } from '#lib/api.ts';
import { hourTicks } from '#lib/dates.ts';
import { momentIn, span } from './format';
import { emptyForm, fromForm, toForm, validTime, withValue } from './form';
import { dayCells, marksOf, position, spanOf } from './marks';
import { runsQuery } from './queries';
import type { Job, Run, Schedule } from './schema';
import { dayWords, formError, headline, scheduleWords, sorted, statusLine } from './words';

const NOW = new Date('2026-12-23T10:40:00Z');
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR).toISOString();
const run = (outcome: Run['outcome'], hours: number): Run => ({
  id: String(1000 - hours),
  outcome,
  due_at: ago(hours),
  started_at: null,
  finished_at: outcome === 'missed' ? null : ago(hours),
  exit_code: null
});
const job = (over: Partial<Job> = {}): Job => ({
  id: '00000000-0000-4000-8000-000000000000',
  name: 'Backup',
  schedule: { kind: 'every', seconds: 3600 },
  grace_seconds: 600,
  status: 'ok',
  created_at: ago(2000),
  next_due_at: null,
  upcoming: [],
  runs: [],
  last_run: null,
  days: [],
  checkin_url: 'https://app.example/in/x',
  health_url: 'https://app.example/health/x',
  ...over
});
const cron = (expr: string, tz = 'UTC'): Schedule => ({ kind: 'cron', expr, tz });

describe('scheduleWords', () => {
  it.each([
    ['0 3 * * *', 'Every day at 03:00'],
    ['0 5,17 * * *', 'Every day at 05:00 and 17:00'],
    ['30 * * * *', 'Every hour at :30'],
    ['*/5 * * * *', 'Every 5 minutes'],
    ['0 6 * * 0', 'Every Sunday at 06:00'],
    ['0 6 * * 7', 'Every Sunday at 06:00'],
    // Not evenly spaced, or not covered: the expression itself.
    ['*/7 * * * *', '*/7 * * * *'],
    ['0 */5 * * *', '0 */5 * * *'],
    ['0 6 1 * 1', '0 6 1 * 1'],
    ['0 6 1 1 *', '0 6 1 1 *']
  ])('%s', (expr, words) => expect(scheduleWords(cron(expr), 'UTC')).toBe(words));

  it('names a zone that is not the screen’s', () => {
    expect(scheduleWords(cron('0 3 * * *', 'Asia/Tokyo'), 'UTC')).toBe(
      'Every day at 03:00 (Asia/Tokyo)'
    );
  });
});

describe('words', () => {
  it('leads with what went wrong', () => {
    const missed = job({ status: 'missed', name: 'A' });
    expect(headline([job(), missed])).toBe('A did not run');
    expect(headline([missed, job({ status: 'failed' })])).toBe('2 jobs did not run or failed');
    expect(headline([job()])).toBe('Every job ran on time');
    expect(sorted([job({ name: 'b' }), job({ name: 'a' }), missed]).map((j) => j.name)).toEqual([
      'A',
      'a',
      'b'
    ]);
  });

  it('says when a run was due, with the date only on another day', () => {
    expect(momentIn('2026-12-23T03:30:00Z', NOW, 'UTC')).toBe('03:30');
    expect(momentIn('2026-12-22T03:30:00Z', NOW, 'UTC')).toBe('22 Dec 03:30');
    const line = statusLine(job({ status: 'missed', last_run: run('missed', 48) }), NOW);
    expect(line).toMatch(/^Missed \d+ Dec \d\d:\d\d, 2 days ago$/);
  });

  it('puts an answer at the field it is about', () => {
    const at = (code: string) => formError(new ApiHttpError(400, code)).field;
    expect(['invalid_schedule', 'schedule_too_often', 'invalid_time_zone', 'x'].map(at)).toEqual([
      'schedule',
      'schedule',
      'zone',
      'form'
    ]);
  });

  it('counts a day', () => {
    const day = { date: '2026-12-01', ok: 2, late: 0, missed: 1, failed: 0, unknown: 0 };
    expect(dayWords(day)).toBe('1 did not run, 2 ran');
  });

  it('shortens a length of time to two units', () => {
    expect(span(48)).toMatch(/^48 sec/);
    expect(span(2 * 86_400 + 3 * 3600 + 60)).toMatch(/^2 days 3 hrs?$/);
  });
});

describe('form', () => {
  it('gives back the schedule it was made from', () => {
    const n = (min: number, max: number) => fc.integer({ min, max });
    const expr = fc.oneof(
      fc.tuple(n(0, 59), n(0, 23)).map(([m, h]) => `${m} ${h} * * *`),
      fc.tuple(n(0, 59), n(0, 23), n(0, 6)).map(([m, h, d]) => `${m} ${h} * * ${d}`),
      fc.tuple(n(0, 59), n(0, 23), n(1, 31)).map(([m, h, d]) => `${m} ${h} ${d} * *`),
      fc.constantFrom('*/5 * * * *', '0 3 1 1 *', '0 3 1 * 1', '0 1-5 * * *')
    );
    const schedule = fc.oneof(
      n(300, 31_536_000).map((seconds): Schedule => ({ kind: 'every', seconds })),
      expr.map((e) => cron(e, 'Asia/Tokyo'))
    );
    fc.assert(
      fc.property(schedule, (s) => {
        expect(fromForm(toForm(s))).toEqual(s);
      })
    );
  });
  it('offers the present value among the choices', () =>
    expect(withValue([300, 600], 420)).toEqual([300, 420, 600]));

  it('validates HH:MM time and never emits NaN or undefined cron fields', () => {
    expect(validTime('03:00')).toBe(true);
    expect(validTime('23:59')).toBe(true);
    expect(validTime('')).toBe(false);
    expect(validTime('24:00')).toBe(false);
    expect(validTime('3:00')).toBe(false);
    const empty = fromForm({ ...emptyForm('UTC'), kind: 'daily', time: '' });
    expect(empty).toEqual({ kind: 'cron', expr: '', tz: 'UTC' });
  });
});

describe('api & polling', () => {
  it('handles valid, malformed, and non-JSON error responses without throwing', async () => {
    const jsonRes = (body: string) =>
      new Response(body, { status: 502, headers: { 'Content-Type': 'application/json' } });
    expect(await errorCode(jsonRes(JSON.stringify({ error: 'unauthorized' })))).toBe(
      'unauthorized'
    );
    expect(await errorCode(jsonRes(''))).toBe('error');
    expect(await errorCode(jsonRes('{truncated'))).toBe('error');
    expect(
      await errorCode(
        new Response('<html>502</html>', { status: 502, headers: { 'Content-Type': 'text/html' } })
      )
    ).toBe('error');
  });

  it('stops polling runs on 4xx errors and keeps polling on 5xx', () => {
    const interval = runsQuery('00000000-0000-4000-8000-000000000000', false).refetchInterval;
    expect(typeof interval).toBe('function');
    if (typeof interval !== 'function') return;
    const check = (error: Error | null) =>
      interval({ state: { error } } as Parameters<typeof interval>[0]);
    expect(check(null)).toBe(30_000);
    expect(check(new ApiHttpError(500, 'internal'))).toBe(30_000);
    expect(check(new ApiHttpError(401, 'unauthorized'))).toBe(false);
    expect(check(new ApiHttpError(404, 'job_not_found'))).toBe(false);
  });
});

describe('marks', () => {
  it('joins marks that would overlap, keeps the worst, and never covers the next', () => {
    const outcome = fc.constantFrom('ok', 'late', 'missed', 'failed', 'unknown');
    fc.assert(
      fc.property(
        fc.array(fc.tuple(outcome, fc.integer({ min: 0, max: 170 })), { maxLength: 60 }),
        fc.double({ min: 0.5, max: 5, noNaN: true }),
        (list, gap) => {
          const runs = list.map(([o, h]) => run(o as Run['outcome'], h));
          const marks = marksOf(job({ runs }), spanOf('week', NOW), gap);
          marks.slice(1).forEach((mark, i) => {
            expect(mark.x - marks[i].x).toBeGreaterThanOrEqual(gap - 1e-9);
          });
          const seen = list.filter(([, h]) => h <= 168).map(([o]) => o);
          expect(marks.some((x) => x.kind === 'failed')).toBe(seen.includes('failed'));
        }
      )
    );
  });

  it('shows an open slot that is late', () => {
    const marks = marksOf(job({ status: 'late', next_due_at: ago(1) }), spanOf('day', NOW), 1);
    expect(marks.map((x) => x.kind)).toEqual(['late']);
    expect(position(NOW.getTime(), spanOf('day', NOW))).toBe(75);
  });

  it('gives 90 days up to today, each with its worst run', () => {
    const day = { date: '2026-12-24', ok: 5, late: 1, missed: 0, failed: 0, unknown: 2 };
    // Already 24 December on Kiritimati.
    const cells = dayCells([day], NOW, 'Pacific/Kiritimati');
    expect(cells).toHaveLength(90);
    expect(cells.at(-1)).toEqual({ date: '2026-12-24', day, worst: 'late' });
    expect(cells[0].worst).toBeNull();
  });

  it('keeps hourTicks on minute 0 across half-hour DST changes', () => {
    const minuteIn = (d: Date, tz: string) =>
      Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, minute: '2-digit' }).format(d));
    for (const [from, to] of [
      ['2026-04-04T12:00:00Z', '2026-04-04T19:00:00Z'],
      ['2026-10-03T12:00:00Z', '2026-10-03T19:00:00Z'],
      ['2026-10-03T15:15:00Z', '2026-10-03T18:00:00Z']
    ] as const) {
      const ticks = hourTicks(new Date(from), new Date(to), 'Australia/Lord_Howe', 1);
      expect(ticks.length).toBeGreaterThan(0);
      for (const t of ticks) expect(minuteIn(t, 'Australia/Lord_Howe')).toBe(0);
    }
  });
});
