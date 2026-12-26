// SPDX-License-Identifier: AGPL-3.0-or-later

// The add and edit form: common schedules as choices, everything else as a cron line.

import { browserZone } from '#lib/dates.ts';
import type { Schedule } from './schema';

export const KINDS = ['daily', 'weekly', 'monthly', 'every', 'cron'] as const;
export type Kind = (typeof KINDS)[number];

export interface ScheduleForm {
  kind: Kind;
  /** HH:MM */
  time: string;
  /** Cron weekday, 0 Sunday to 6. */
  weekday: number;
  day: number;
  seconds: number;
  expr: string;
  tz: string;
}

/** Intervals and delays the form offers, in seconds. */
export const INTERVALS = [300, 600, 900, 1800, 3600, 10_800, 21_600, 43_200, 86_400];
export const GRACES = [300, 600, 1800, 3600, 10_800, 21_600, 86_400];

/** The choices, with the present value among them. */
export const withValue = (choices: number[], value: number) =>
  [...new Set([...choices, value])].sort((a, b) => a - b);

export const emptyForm = (tz = browserZone()): ScheduleForm => ({
  kind: 'daily',
  time: '03:00',
  weekday: 0,
  day: 1,
  seconds: 3600,
  expr: '0 3 * * *',
  tz
});

export function toForm(s: Schedule): ScheduleForm {
  if (s.kind === 'every') return { ...emptyForm(), kind: 'every', seconds: s.seconds };
  const base = { ...emptyForm(s.tz), expr: s.expr };
  const match = /^(\d{1,2}) (\d{1,2}) (\*|\d{1,2}) \* (\*|[0-7])$/.exec(s.expr);
  if (!match) return { ...base, kind: 'cron' };
  const [, minute, hour, day, week] = match;
  const time = `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
  if (day === '*' && week === '*') return { ...base, kind: 'daily', time };
  if (day === '*') return { ...base, kind: 'weekly', time, weekday: Number(week) % 7 };
  if (week === '*') return { ...base, kind: 'monthly', time, day: Number(day) };
  return { ...base, kind: 'cron' };
}

const TIME_24H = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Whether `time` is a valid 24-hour HH:MM value. */
export const validTime = (time: string) => TIME_24H.test(time);

export function fromForm(f: ScheduleForm): Schedule {
  if (f.kind === 'every') return { kind: 'every', seconds: f.seconds };
  if (f.kind === 'cron') {
    return { kind: 'cron', expr: f.expr.trim().replace(/\s+/g, ' '), tz: f.tz.trim() };
  }
  const match = TIME_24H.exec(f.time);
  if (!match) return { kind: 'cron', expr: '', tz: f.tz.trim() };
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const expr = {
    daily: `${minute} ${hour} * * *`,
    weekly: `${minute} ${hour} * * ${f.weekday}`,
    monthly: `${minute} ${hour} ${f.day} * *`
  }[f.kind];
  return { kind: 'cron', expr, tz: f.tz.trim() };
}
