// SPDX-License-Identifier: AGPL-3.0-or-later

// Due moments of a schedule (SPEC.md "Schedule"). Pure; the time comes in as an argument.

import { CronExpressionParser } from 'cron-parser';
import { LRUCache } from 'lru-cache';
import type { ErrorCode, Schedule } from '../jobs/schema.ts';
import { cronMinGapMs, validTimeZone } from './cron-gap.ts';

const MIN_GAP_MS = 5 * 60_000;
const UPCOMING_MS = 604_800_000;
const UPCOMING_MAX = 200;

/** Why a schedule cannot be used, or null. Its lengths and limits are the schema's. */
export function scheduleProblem(s: Schedule): ErrorCode | null {
  if (s.kind === 'every') return null;
  if (!validTimeZone(s.tz)) return 'invalid_time_zone';
  const gap = cronMinGapMs(s.expr, s.tz);
  if (gap === null) return 'invalid_schedule';
  if (gap < MIN_GAP_MS) return 'schedule_too_often';
  try {
    nextDue(s, new Date());
    return null;
  } catch {
    return 'invalid_schedule'; // a date that never comes, such as 31 February
  }
}

const HOUR_MS = 3_600_000;
const DST_LOOKBACK_MS = 3 * HOUR_MS;
const offsetFormats = new LRUCache<string, Intl.DateTimeFormat>({ max: 100 });

function offsetAt(tz: string, ms: number): string {
  let fmt = offsetFormats.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en', { timeZone: tz, timeZoneName: 'longOffset' });
    offsetFormats.set(tz, fmt);
  }
  return fmt.formatToParts(ms).find((p) => p.type === 'timeZoneName')?.value ?? '';
}

/** Every due moment after t, in order. Throws when a cron date never comes. */
export function* duesAfter(s: Schedule, t: Date): Generator<Date, never> {
  if (s.kind === 'every') {
    for (let i = 1; ; i++) yield new Date(t.getTime() + i * s.seconds * 1000);
  }
  // When t is just after a DST change, start before the change so cron-parser does not
  // emit a second firing in a repeated hour or skip a shifted firing in a skipped hour.
  const back = t.getTime() - DST_LOOKBACK_MS;
  const start = offsetAt(s.tz, back) === offsetAt(s.tz, t.getTime()) ? t : new Date(back);
  const cron = CronExpressionParser.parse(s.expr, { tz: s.tz, currentDate: start });
  for (;;) {
    const due = cron.next().toDate();
    if (due > t) yield due;
  }
}

/** The first due moment after t. */
export const nextDue = (s: Schedule, t: Date): Date => duesAfter(s, t).next().value;

/** Cron times are slow to work out and the screen asks every 30 s; an hour's answer serves them all. */
const cronTimes = new LRUCache<string, Date[]>({ max: 500 });

function cronDues(s: Schedule & { kind: 'cron' }, now: Date): Date[] {
  const hour = Math.floor(now.getTime() / HOUR_MS);
  const key = `${hour} ${s.tz} ${s.expr}`;
  const known = cronTimes.get(key);
  if (known) return known;
  const end = (hour + 1) * HOUR_MS + UPCOMING_MS;
  const dues: Date[] = [];
  // 12 more than the answer holds: those that may pass within the hour.
  for (const due of duesAfter(s, new Date(hour * HOUR_MS - 1))) {
    if (due.getTime() > end || dues.length >= UPCOMING_MAX + 12) break;
    dues.push(due);
  }
  cronTimes.set(key, dues);
  return dues;
}

/** Due moments from now to 7 days ahead, starting with the open slot. */
export function upcoming(s: Schedule, open: Date | null, now: Date): Date[] {
  if (!open) return [];
  const end = now.getTime() + UPCOMING_MS;
  const from = Math.max(open.getTime(), now.getTime() + 1);
  if (s.kind === 'cron') {
    return cronDues(s, now)
      .filter((d) => d.getTime() >= from && d.getTime() <= end)
      .slice(0, UPCOMING_MAX);
  }
  const step = s.seconds * 1000;
  const first = open > now ? open.getTime() : now.getTime() + step;
  const count = Math.min(UPCOMING_MAX, Math.max(0, Math.floor((end - first) / step) + 1));
  return Array.from({ length: count }, (_, i) => new Date(first + i * step));
}
