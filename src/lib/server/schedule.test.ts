// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import type { Schedule } from '../jobs/schema.ts';
import { nextDue, scheduleProblem, upcoming } from './schedule.ts';

const cron = (expr: string, tz = 'UTC'): Schedule => ({ kind: 'cron', expr, tz });
const at = (iso: string) => new Date(iso);
const next = (s: Schedule, iso: string) => nextDue(s, at(iso)).toISOString();

describe('scheduleProblem', () => {
  it.each([
    [cron('0 3 * * *', 'Asia/Jerusalem'), null],
    [cron('*/5 * * * *'), null],
    [{ kind: 'every', seconds: 300 } as const, null],
    [cron('*/4 * * * *'), 'schedule_too_often'],
    [cron('0,2 3 * * 0'), 'schedule_too_often'],
    [cron('0,2 3 29 2 *'), 'schedule_too_often'],
    [cron('0,5 3 29 2 *'), null],
    [cron('0 0 31 2 *'), 'invalid_schedule'],
    [cron('61 * * * *'), 'invalid_schedule'],
    [cron('0 0 3 * * *'), 'invalid_schedule'],
    [cron('@daily'), 'invalid_schedule'],
    [cron('0 3 * * *', 'Mars/Base'), 'invalid_time_zone'],
    [cron('0 3 * * *', '+02:00'), 'invalid_time_zone'],
    // 01:56 LHST (15:26Z) to 02:30 LHDT (15:30Z) is 4 minutes at Lord Howe spring-forward.
    [cron('30,56 1,2 * * *', 'Australia/Lord_Howe'), 'schedule_too_often']
  ])('%j gives %s', (s, problem) => expect(scheduleProblem(s)).toBe(problem));
});

describe('nextDue', () => {
  it('is strictly after the moment', () => {
    expect(next(cron('0 3 * * *'), '2026-12-23T03:00:00Z')).toBe('2026-12-24T03:00:00.000Z');
    expect(next(cron('0 3 * * *'), '2026-12-23T02:59:59Z')).toBe('2026-12-23T03:00:00.000Z');
  });

  it('keeps the wall-clock time across daylight-saving changes', () => {
    const jerusalem = cron('0 5 * * *', 'Asia/Jerusalem');
    // Summer time starts on Friday 27 March 2026 and ends on Sunday 25 October 2026.
    expect(next(jerusalem, '2026-03-26T04:00:00Z')).toBe('2026-03-27T02:00:00.000Z');
    expect(next(jerusalem, '2026-10-24T03:00:00Z')).toBe('2026-10-25T03:00:00.000Z');
    const york = cron('30 9 * * *', 'America/New_York');
    expect(next(york, '2026-03-07T15:00:00Z')).toBe('2026-03-08T13:30:00.000Z');
    expect(next(york, '2026-10-31T14:00:00Z')).toBe('2026-11-01T14:30:00.000Z');
  });

  it('fires once a day when its hour is skipped or repeated', () => {
    for (const [tz, expr, from] of [
      ['America/New_York', '30 2 * * *', '2026-03-06T12:00:00Z'],
      ['America/New_York', '30 1 * * *', '2026-10-30T12:00:00Z'],
      ['Asia/Jerusalem', '30 1 * * *', '2026-10-23T12:00:00Z']
    ] as const) {
      const s = cron(expr, tz);
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz });
      const days: string[] = [];
      let t = at(from);
      for (let i = 0; i < 4; i++) {
        t = nextDue(s, t);
        days.push(day.format(t));
      }
      expect(new Set(days).size, `${expr} ${tz}: ${days.join(' ')}`).toBe(4);
    }
  });

  it('stays on the schedule sequence when queried inside a DST repeated or skipped hour', () => {
    // Fall-back: 01:55 EDT (05:55Z) already ran; querying at 01:01 EST (06:01Z) must not open 01:55 EST.
    expect(next(cron('55 1 * * *', 'America/New_York'), '2026-11-01T06:01:00Z')).toBe(
      '2026-11-02T06:55:00.000Z'
    );
    expect(next(cron('30 2 * * *', 'Europe/Berlin'), '2026-10-25T01:05:00Z')).toBe(
      '2026-10-26T01:30:00.000Z'
    );
    // Spring-forward: 02:30 shifts to 03:30 EDT (07:30Z); querying at 03:05 EDT (07:05Z) must not skip it.
    expect(next(cron('30 2 * * *', 'America/New_York'), '2026-03-08T07:05:00Z')).toBe(
      '2026-03-08T07:30:00.000Z'
    );
  });

  it('handles half-hour DST changes in Australia/Lord_Howe without throwing or skipping', () => {
    // Fall-back on 2026-04-05 (02:00 +11:00 -> 01:30 +10:30 at 15:00Z): must not throw loop limit.
    expect(next(cron('0 2 * * *', 'Australia/Lord_Howe'), '2026-04-04T12:00:00Z')).toBe(
      '2026-04-04T15:30:00.000Z'
    );
    expect(next(cron('15 2 * * *', 'Australia/Lord_Howe'), '2026-04-04T12:00:00Z')).toBe(
      '2026-04-04T15:45:00.000Z'
    );
    expect(next(cron('0 1 * * *', 'Australia/Lord_Howe'), '2026-04-04T12:00:00Z')).toBe(
      '2026-04-04T14:00:00.000Z'
    );
    expect(next(cron('0 3 * * *', 'Australia/Lord_Howe'), '2026-04-04T12:00:00Z')).toBe(
      '2026-04-04T16:30:00.000Z'
    );
    expect(next(cron('0 * * * *', 'Australia/Lord_Howe'), '2026-04-04T14:00:00Z')).toBe(
      '2026-04-04T15:30:00.000Z'
    );
    // Repeated 01:30..01:59 fires once for a daily job, even when queried inside the second 01:30..01:59.
    expect(next(cron('45 1 * * *', 'Australia/Lord_Howe'), '2026-04-04T15:05:00Z')).toBe(
      '2026-04-05T15:15:00.000Z'
    );
    // Spring-forward on 2026-10-04 (02:00 +10:30 -> 02:30 +11:00 at 15:30Z):
    // 02:00 and 02:15 shift +30 min to 02:30 and 02:45 LHDT rather than skipping the day.
    expect(next(cron('0 2 * * *', 'Australia/Lord_Howe'), '2026-10-03T12:00:00Z')).toBe(
      '2026-10-03T15:30:00.000Z'
    );
    expect(next(cron('15 2 * * *', 'Australia/Lord_Howe'), '2026-10-03T12:00:00Z')).toBe(
      '2026-10-03T15:45:00.000Z'
    );
    // 02:30 LHDT exists at 15:30Z and must not jump to 03:30 LHDT (16:30Z).
    expect(next(cron('30 2 * * *', 'Australia/Lord_Howe'), '2026-10-03T15:00:00Z')).toBe(
      '2026-10-03T15:30:00.000Z'
    );
    // Sub-hourly schedule must not skip 02:30 and 02:45 LHDT.
    expect(next(cron('*/15 * * * *', 'Australia/Lord_Howe'), '2026-10-03T15:15:00Z')).toBe(
      '2026-10-03T15:30:00.000Z'
    );
    expect(next(cron('*/15 * * * *', 'Australia/Lord_Howe'), '2026-10-03T15:30:00Z')).toBe(
      '2026-10-03T15:45:00.000Z'
    );
  });

  it('stays consistent across both DST changes in Lord_Howe, Berlin and New_York', () => {
    const windows = [
      ['Australia/Lord_Howe', '2026-04-04T13:00:00Z', '2026-04-04T17:00:00Z'],
      ['Australia/Lord_Howe', '2026-10-03T13:00:00Z', '2026-10-03T17:00:00Z'],
      ['Europe/Berlin', '2026-03-28T23:30:00Z', '2026-03-29T03:30:00Z'],
      ['Europe/Berlin', '2026-10-24T23:30:00Z', '2026-10-25T03:30:00Z'],
      ['America/New_York', '2026-03-08T05:30:00Z', '2026-03-08T09:30:00Z'],
      ['America/New_York', '2026-11-01T04:30:00Z', '2026-11-01T08:30:00Z']
    ] as const;
    for (const [tz, startIso, endIso] of windows) {
      for (const expr of ['0 2 * * *', '15 2 * * *', '30 2 * * *', '45 1 * * *', '*/15 * * * *']) {
        const s = cron(expr, tz);
        const startMs = Date.parse(startIso);
        const endMs = Date.parse(endIso);
        const canon: number[] = [];
        let cur = new Date(startMs - 12 * 3_600_000);
        while (cur.getTime() <= endMs + 36 * 3_600_000) {
          cur = nextDue(s, cur);
          canon.push(cur.getTime());
        }
        for (let ms = startMs; ms <= endMs; ms += 10 * 60_000) {
          const want = canon.find((c) => c > ms);
          expect(
            nextDue(s, new Date(ms)).getTime(),
            `${tz} ${expr} @ ${new Date(ms).toISOString()}`
          ).toBe(want);
        }
      }
    }
  });
});

describe('upcoming', () => {
  const now = at('2026-12-23T10:00:00Z');
  it('starts with the open slot and stops after 7 days or 200 moments', () => {
    const daily = upcoming(cron('0 3 * * *'), at('2026-12-24T03:00:00Z'), now);
    expect(daily).toHaveLength(7);
    expect(daily[0].toISOString()).toBe('2026-12-24T03:00:00.000Z');
    expect(upcoming({ kind: 'every', seconds: 300 }, at('2026-12-23T10:01:00Z'), now)).toHaveLength(
      200
    );
  });
  it('leaves out an overdue slot, and is empty without an open one', () => {
    const list = upcoming(cron('0 * * * *'), at('2026-12-23T09:00:00Z'), now);
    expect(list[0].toISOString()).toBe('2026-12-23T11:00:00.000Z');
    expect(upcoming(cron('0 * * * *'), null, now)).toEqual([]);
  });
});
