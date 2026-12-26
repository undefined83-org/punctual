// SPDX-License-Identifier: AGPL-3.0-or-later

// Schedules, states and errors as sentences.

import { ApiHttpError } from '#lib/api.ts';
import { browserZone } from '#lib/dates.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { count, momentIn, span } from './format';
import type { Mark } from './marks';
import type { Day, Job, Outcome, Schedule, Status } from './schema';

const list = (items: string[]) =>
  new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(items);
const pad = (n: string | number) => String(n).padStart(2, '0');

/** "Sunday" for a cron weekday; 0 and 7 are both Sunday. */
export function weekday(n: number): string {
  // 4 January 2026 is a Sunday.
  const day = new Date(Date.UTC(2026, 0, 4 + (n % 7), 12));
  return new Intl.DateTimeFormat(getLocale(), { weekday: 'long', timeZone: 'UTC' }).format(day);
}

function cronWords(expr: string): string | null {
  const [min, hour, day, month, week] = expr.trim().split(/\s+/);
  if (month !== '*') return null;
  const number = /^\d+$/;
  const numbers = /^\d+(,\d+)*$/;
  const everyDay = day === '*' && week === '*';
  const step = /^\*\/(\d+)$/;
  if (everyDay && hour === '*') {
    const minutes = step.exec(min)?.[1];
    // "*/7" starts again every hour, so only an even part of an hour is "every".
    if (minutes && 60 % Number(minutes) === 0) return m.every_minutes({ count: Number(minutes) });
    return number.test(min) ? m.every_hour_at({ minute: pad(min) }) : null;
  }
  if (!number.test(min)) return null;
  const hours = step.exec(hour)?.[1];
  if (everyDay && hours && 24 % Number(hours) === 0) {
    return m.every_hours_at({ count: Number(hours), minute: pad(min) });
  }
  if (!numbers.test(hour)) return null;
  const times = list(hour.split(',').map((h) => `${pad(h)}:${pad(min)}`));
  if (everyDay) return m.every_day_at({ times });
  if (day === '*') {
    if (week === '1-5') return m.weekdays_at({ times });
    if (!numbers.test(week)) return null;
    return m.every_weekday_at({
      days: list(week.split(',').map((w) => weekday(Number(w)))),
      times
    });
  }
  return week === '*' && number.test(day) ? m.monthly_at({ day, times }) : null;
}

/** "Every day at 03:00". A cron these words do not cover shows as itself; another zone is named. */
export function scheduleWords(s: Schedule, zone = browserZone()): string {
  if (s.kind === 'every') {
    return s.seconds === 3600 ? m.every_hour() : m.every_span({ span: span(s.seconds, 'long') });
  }
  const words = cronWords(s.expr) ?? s.expr;
  return s.tz === zone ? words : m.in_zone({ schedule: words, zone: s.tz });
}

const STATUS: Record<Status, () => string> = {
  ok: m.status_ok,
  late: m.status_late,
  missed: m.status_missed,
  failed: m.status_failed,
  new: m.status_new,
  paused: m.status_paused
};
export const statusWord = (s: Status) => STATUS[s]();

const OUTCOME: Record<Outcome | 'due', () => string> = {
  ok: m.outcome_ok,
  late: m.outcome_late,
  missed: m.outcome_missed,
  failed: m.outcome_failed,
  unknown: m.outcome_unknown,
  due: m.outcome_due
};
export const outcomeWord = (o: Mark['kind']) => OUTCOME[o]();

const RANK: Record<Status, number> = { missed: 0, failed: 0, late: 1, new: 2, ok: 3, paused: 4 };

/** Problems first, then by name. */
export function sorted(jobs: Job[]): Job[] {
  const { compare } = new Intl.Collator(getLocale());
  return [...jobs].sort((a, b) => RANK[a.status] - RANK[b.status] || compare(a.name, b.name));
}

export function headline(jobs: Job[]): string {
  const bad = jobs.filter((j) => j.status === 'missed' || j.status === 'failed');
  if (bad.length > 1) return m.headline_problems({ count: bad.length });
  if (bad.length === 1) {
    const { name, status } = bad[0];
    return status === 'failed' ? m.headline_failed({ name }) : m.headline_missed({ name });
  }
  const late = jobs.filter((j) => j.status === 'late');
  if (late.length > 1) return m.headline_late_many({ count: late.length });
  if (late.length === 1) return m.headline_late({ name: late[0].name });
  if (jobs.every((j) => j.status === 'paused')) return m.headline_paused();
  if (jobs.every((j) => j.status === 'new' || j.status === 'paused')) return m.headline_waiting();
  return m.headline_ok();
}

/** The line below a job's name. */
export function statusLine(job: Job, now: Date): string {
  const since = (at: string) => ({
    time: momentIn(at, now),
    ago: span((now.getTime() - Date.parse(at)) / 1000)
  });
  const run = job.last_run;
  const ranAt = run && (run.finished_at ?? run.due_at);
  switch (job.status) {
    case 'missed':
      return run?.due_at ? m.line_missed(since(run.due_at)) : statusWord('missed');
    case 'failed':
      return ranAt ? m.line_failed(since(ranAt)) : statusWord('failed');
    case 'late':
      return job.next_due_at ? m.line_late(since(job.next_due_at)) : statusWord('late');
    case 'new':
      return m.line_new();
    case 'paused':
      return m.line_paused();
    case 'ok':
      return scheduleWords(job.schedule);
  }
}

/** "2 ran, 1 late" for a day of the history. */
export function dayWords(day: Day): string {
  const parts = [
    [day.failed, m.part_failed],
    [day.missed, m.part_missed],
    [day.late, m.part_late],
    [day.unknown, m.part_unknown],
    [day.ok, m.part_ok]
  ] as const;
  return new Intl.ListFormat(getLocale(), { type: 'unit', style: 'short' }).format(
    parts.filter(([n]) => n > 0).map(([n, word]) => word({ count: count(n) }))
  );
}

/** Which field of the form an answer is about, and what to say there. */
export function formError(error: Error): {
  field: 'name' | 'schedule' | 'zone' | 'form';
  text: string;
} {
  const code = error instanceof ApiHttpError ? error.code : '';
  if (code === 'invalid_schedule') return { field: 'schedule', text: m.error_schedule() };
  if (code === 'schedule_too_often') return { field: 'schedule', text: m.error_too_often() };
  if (code === 'invalid_time_zone') return { field: 'zone', text: m.error_zone() };
  return { field: 'form', text: m.action_failed() };
}
