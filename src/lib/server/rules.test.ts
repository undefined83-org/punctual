// SPDX-License-Identifier: AGPL-3.0-or-later

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Outcome, Schedule } from '../jobs/schema.ts';
import { sameSchedule } from './edit.ts';
import {
  alertFor,
  closeSlots,
  MAX_SLOTS,
  outageBetween,
  planCheckin,
  reopen,
  statusOf,
  type JobState,
  type LastRun
} from './rules.ts';

const at = (time: string) => new Date(`2026-12-23T${time}Z`);
const DAILY: Schedule = { kind: 'cron', expr: '0 3 * * *', tz: 'UTC' };
const HOURLY: Schedule = { kind: 'every', seconds: 3600 };
const job = (over: Partial<JobState> = {}): JobState => ({
  schedule: DAILY,
  graceMs: 30 * 60_000,
  nextDueAt: at('03:00:00'),
  startedAt: null,
  paused: false,
  ...over
});
const tomorrow = new Date('2026-12-24T03:00:00Z');

describe('planCheckin', () => {
  const plan = (j: JobState, t: Date, last: LastRun | null = null, bad = false) =>
    planCheckin(j, last, t, bad);

  it('answers the open slot on time, and up to 60 s early without opening it again', () => {
    const answered = { outcome: 'ok', row: 'new', dueAt: at('03:00:00'), nextDueAt: tomorrow };
    expect(plan(job(), at('03:10:00'))).toMatchObject(answered);
    expect(plan(job(), at('02:59:00'))).toMatchObject(answered);
  });

  it('takes an earlier check-in as a run by hand and leaves the slot open', () => {
    expect(plan(job(), at('02:58:59'))).toMatchObject({
      outcome: 'ok',
      dueAt: null,
      nextDueAt: at('03:00:00')
    });
  });

  it('is late after due + grace, on time at exactly that moment', () => {
    expect(plan(job(), at('03:30:00')).outcome).toBe('ok');
    expect(plan(job(), new Date(at('03:30:00').getTime() + 1)).outcome).toBe('late');
  });

  it('turns the newest missed run into the late one', () => {
    const last: LastRun = { outcome: 'missed', dueAt: at('03:00:00') };
    const open = job({ nextDueAt: tomorrow });
    const want = { row: 'last', dueAt: at('03:00:00'), nextDueAt: tomorrow };
    expect(plan(open, at('09:00:00'), last)).toMatchObject({ ...want, outcome: 'late' });
    expect(plan(open, at('09:00:00'), last, true)).toMatchObject({ ...want, outcome: 'failed' });
  });

  it('answers the later slot, not the missed one, once the later one is due', () => {
    const last: LastRun = { outcome: 'missed', dueAt: at('03:00:00') };
    const plan2 = plan(job({ nextDueAt: tomorrow }), new Date('2026-12-24T03:01:00Z'), last);
    expect(plan2).toMatchObject({ row: 'new', outcome: 'ok', dueAt: tomorrow });
  });

  it('takes a second check-in in one slot as an extra run', () => {
    const last: LastRun = { outcome: 'ok', dueAt: at('03:00:00') };
    expect(plan(job({ nextDueAt: tomorrow }), at('03:20:00'), last)).toMatchObject({
      row: 'new',
      dueAt: null,
      nextDueAt: tomorrow
    });
  });

  it('counts an interval from every check-in, early ones too', () => {
    const j = job({ schedule: HOURLY });
    expect(plan(j, at('02:30:00'))).toMatchObject({ dueAt: null, nextDueAt: at('03:30:00') });
    expect(plan(j, at('03:10:00')).nextDueAt).toEqual(at('04:10:00'));
  });

  it('does not move an interval slot backwards on an out-of-order check-in', () => {
    const j = job({ schedule: HOURLY, nextDueAt: at('04:00:05') });
    expect(plan(j, at('03:00:00'))).toMatchObject({ dueAt: null, nextDueAt: at('04:00:05') });
  });

  it('opens the first slot of a new job, and none for a paused one', () => {
    expect(plan(job({ nextDueAt: null }), at('10:00:00')).nextDueAt).toEqual(tomorrow);
    expect(plan(job({ nextDueAt: null, paused: true }), at('10:00:00')).nextDueAt).toBeNull();
  });

  it('takes a start of the last 7 days', () => {
    const t = at('03:10:00');
    const started = (startedAt: Date) => plan(job({ startedAt }), t).startedAt;
    expect(started(at('03:00:05'))).toEqual(at('03:00:05'));
    expect(started(new Date('2026-12-16T03:09:59Z'))).toBeNull();
    expect(started(at('03:10:01'))).toBeNull();
  });

  it('does not open a duplicate cron slot when a check-in lands in a DST fall-back repeated hour', () => {
    const fallBack = job({
      schedule: { kind: 'cron', expr: '55 1 * * *', tz: 'America/New_York' },
      graceMs: 30 * 60_000,
      nextDueAt: new Date('2026-11-01T05:55:00Z')
    });
    const res = plan(fallBack, new Date('2026-11-01T06:01:00Z'));
    expect(res).toMatchObject({
      outcome: 'ok',
      dueAt: new Date('2026-11-01T05:55:00Z'),
      nextDueAt: new Date('2026-11-02T06:55:00Z')
    });
  });

  it('does not miss an on-time check-in across Australia/Lord_Howe DST changes', () => {
    // Spring-forward: first check-in at 01:30 LHST opens 02:30 LHDT (15:30Z), not 03:30 LHDT.
    const spring = job({
      schedule: { kind: 'cron', expr: '30 2 * * *', tz: 'Australia/Lord_Howe' },
      graceMs: 10 * 60_000,
      nextDueAt: null
    });
    const opened = plan(spring, new Date('2026-10-03T15:00:00Z'));
    expect(opened.nextDueAt).toEqual(new Date('2026-10-03T15:30:00Z'));
    const onTime = plan(
      { ...spring, nextDueAt: opened.nextDueAt },
      new Date('2026-10-03T15:30:10Z')
    );
    expect(onTime).toMatchObject({
      outcome: 'ok',
      dueAt: new Date('2026-10-03T15:30:00Z'),
      nextDueAt: new Date('2026-10-04T15:30:00Z')
    });
    // Fall-back: 02:00 daily job opens 02:00 LHST (15:30Z) without throwing.
    const fall = job({
      schedule: { kind: 'cron', expr: '0 2 * * *', tz: 'Australia/Lord_Howe' },
      graceMs: 10 * 60_000,
      nextDueAt: new Date('2026-04-03T15:00:00Z')
    });
    const prev = plan(fall, new Date('2026-04-03T15:00:05Z'));
    expect(prev.nextDueAt).toEqual(new Date('2026-04-04T15:30:00Z'));
  });
});

describe('closeSlots', () => {
  it('waits for the whole grace, then misses the slot and opens the next', () => {
    expect(closeSlots(job(), null, at('03:30:00')).closed).toEqual([]);
    expect(closeSlots(job(), null, at('03:31:00'))).toEqual({
      closed: [{ dueAt: at('03:00:00'), outcome: 'missed' }],
      nextDueAt: tomorrow
    });
  });

  it('closes several slots in a row, at most MAX_SLOTS at once', () => {
    const j = job({ schedule: HOURLY });
    expect(closeSlots(j, null, at('06:31:00')).closed.map((s) => s.dueAt)).toEqual(
      ['03:00:00', '04:00:00', '05:00:00', '06:00:00'].map(at)
    );
    const year = closeSlots(j, null, new Date('2027-12-23T03:00:00Z'));
    expect(year.closed).toHaveLength(MAX_SLOTS);
  });

  it('calls a slot unknown when its window touches our outage, also in a later pass', () => {
    const outage = { from: at('03:20:00'), to: at('05:10:00') };
    const outcomes = (now: string) =>
      closeSlots(job({ schedule: HOURLY }), outage, at(now)).closed.map((s) => s.outcome);
    expect(outcomes('05:10:00')).toEqual(['unknown', 'unknown']);
    // 05:00 was due while we were away and expires after it; 06:00 is an ordinary miss.
    expect(outcomes('06:31:00')).toEqual(['unknown', 'unknown', 'unknown', 'missed']);
  });

  it('tracks multiple disjoint outages without excusing slots strictly between them', () => {
    const outages = [
      { from: at('03:10:00'), to: at('03:20:00') },
      { from: at('05:10:00'), to: at('05:20:00') }
    ];
    const outcomes = closeSlots(
      job({ schedule: HOURLY, graceMs: 600_000 }),
      outages,
      at('06:31:00')
    ).closed.map((s) => s.outcome);
    // 03:00..03:10 touches outage 1, 04:00..04:10 is between outages (missed),
    // 05:00..05:10 touches outage 2, 06:00..06:10 is after both (missed).
    expect(outcomes).toEqual(['unknown', 'missed', 'unknown', 'missed']);
  });

  it('sees an outage only in a gap over 5 minutes', () => {
    expect(outageBetween(null, at('03:00:00'))).toBeNull();
    expect(outageBetween(at('03:00:00'), at('03:05:00'))).toBeNull();
    expect(outageBetween(at('03:00:00'), at('03:05:01'))).toEqual({
      from: at('03:00:00'),
      to: at('03:05:01')
    });
  });
});

describe('statusOf', () => {
  it.each([
    [{ paused: true, nextDueAt: null }, 'missed', 'paused'],
    [{ paused: false, nextDueAt: null }, null, 'new'],
    [{ paused: false, nextDueAt: at('03:00:00') }, 'missed', 'missed'],
    [{ paused: false, nextDueAt: at('03:00:00') }, 'failed', 'failed'],
    [{ paused: false, nextDueAt: at('03:00:00') }, 'ok', 'late'],
    [{ paused: false, nextDueAt: at('04:00:00') }, 'late', 'ok']
  ] as const)('%j after %s is %s', (j, answered, status) =>
    expect(statusOf(j, answered, at('03:10:00'))).toBe(status)
  );
});

describe('alertFor', () => {
  it('rings once for a problem and once when it is over', () => {
    const seen: (string | null)[] = [];
    let alerting = false;
    const runs: Outcome[] = ['ok', 'missed', 'missed', 'unknown', 'failed', 'late', 'ok', 'failed'];
    for (const o of runs) {
      const alert = alertFor(alerting, o);
      seen.push(alert);
      if (alert) alerting = alert !== 'recovered';
    }
    expect(seen).toEqual([null, 'missed', null, null, null, 'recovered', null, 'failed']);
  });
});

describe('reopen', () => {
  const ran = (finishedAt: Date | null, dueAt: Date | null = null) => ({ finishedAt, dueAt });
  it('keeps waiting for a first check-in', () => {
    expect(reopen(HOURLY, null, at('03:00:00'))).toBeNull();
  });
  it('counts an interval from the last check-in, or from now when that has passed', () => {
    expect(reopen(HOURLY, ran(at('02:30:00')), at('03:00:00'))).toEqual(at('03:30:00'));
    expect(reopen(HOURLY, ran(at('01:00:00')), at('03:00:00'))).toEqual(at('04:00:00'));
  });
  it('does not open a slot that an early check-in answered, even after an extra run', () => {
    expect(reopen(DAILY, ran(at('02:59:30'), at('03:00:00')), at('02:59:40'))).toEqual(tomorrow);
    expect(reopen(DAILY, ran(at('02:59:35'), null), at('02:59:40'), at('03:00:00'))).toEqual(
      tomorrow
    );
    expect(reopen(DAILY, ran(at('01:00:00')), at('02:00:00'))).toEqual(at('03:00:00'));
  });
});

describe('sameSchedule', () => {
  it('matches schedules regardless of jsonb object key order', () => {
    const fromClient: Schedule = { kind: 'cron', expr: '0 3 * * *', tz: 'UTC' };
    const fromJsonb = JSON.parse('{"tz":"UTC","expr":"0 3 * * *","kind":"cron"}') as Schedule;
    expect(sameSchedule(fromClient, fromJsonb)).toBe(true);
    expect(sameSchedule(fromClient, { kind: 'cron', expr: '0 4 * * *', tz: 'UTC' })).toBe(false);
    expect(sameSchedule(HOURLY, { kind: 'every', seconds: 3600 })).toBe(true);
    expect(sameSchedule(HOURLY, { kind: 'every', seconds: 1800 })).toBe(false);
    expect(sameSchedule(fromClient, HOURLY)).toBe(false);
  });
});

/** Plays check-ins and passes against the rules, as the SQL modules do. */
function play(schedule: Schedule, steps: { gap: number; pass: boolean; bad: boolean }[]) {
  const runs: LastRun[] = [];
  let state = job({ schedule, nextDueAt: null });
  let now = at('00:00:00');
  const opened: number[] = [];
  for (const step of steps) {
    now = new Date(now.getTime() + step.gap * 1000);
    if (step.pass) {
      const { closed, nextDueAt } = closeSlots(state, null, now);
      runs.push(...closed);
      state = { ...state, nextDueAt };
    } else {
      const plan = planCheckin(state, runs.at(-1) ?? null, now, step.bad);
      const run = { outcome: plan.outcome, dueAt: plan.dueAt };
      if (plan.row === 'last') runs[runs.length - 1] = run;
      else runs.push(run);
      state = { ...state, nextDueAt: plan.nextDueAt };
    }
    if (state.nextDueAt) opened.push(state.nextDueAt.getTime());
  }
  return { runs, opened };
}

it('gives every slot at most one run and never moves the open slot back', () => {
  const step = fc.record({
    gap: fc.integer({ min: 1, max: 90_000 }),
    pass: fc.boolean(),
    bad: fc.boolean()
  });
  const schedules = fc.constantFrom<Schedule>(DAILY, HOURLY, {
    kind: 'cron',
    expr: '*/30 * * * *',
    tz: 'Asia/Jerusalem'
  });
  fc.assert(
    fc.property(schedules, fc.array(step, { maxLength: 25 }), (schedule, steps) => {
      const { runs, opened } = play(schedule, steps);
      const slots = runs.flatMap((r) => (r.dueAt ? [r.dueAt.getTime()] : []));
      expect(new Set(slots).size).toBe(slots.length);
      expect(opened).toEqual([...opened].sort((a, b) => a - b));
    }),
    { numRuns: 200 }
  );
});
