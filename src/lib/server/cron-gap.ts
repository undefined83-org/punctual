// SPDX-License-Identifier: AGPL-3.0-or-later

// How close together a cron schedule can fire (schedule.ts refuses schedules
// that fire more often than every 5 minutes).

import { cronDuesAfter, parseCron } from './cron.ts';

/** A cron field of digits, `*`, `,`, `-` and `/` only: no names, `H`, `L`, `W`, `#` or `?`. */
const CRON_FIELD = /^[0-9*,/-]+$/;
/** How far ahead a schedule's spacing is checked, and how many occurrences per window at most. */
const CRON_HORIZON_MS = 400 * 86_400_000;
const CRON_WINDOW_MAX = 600;
// Anchor on a leap year so 29 February schedules are included in the 400-day horizon.
const CRON_FROM = Date.parse('2028-01-01T00:00:00Z');

/** An IANA zone name (no numeric offsets) that this runtime knows. */
export function validTimeZone(tz: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function offsetMinutes(fmt: Intl.DateTimeFormat, t: number): string {
  return fmt.formatToParts(t).find((p) => p.type === 'timeZoneName')?.value ?? '';
}

/** Instants within the horizon where the zone's UTC offset changes, to the day. */
function offsetChanges(tz: string): number[] {
  const fmt = new Intl.DateTimeFormat('en', { timeZone: tz, timeZoneName: 'longOffset' });
  const out: number[] = [];
  let prev = offsetMinutes(fmt, CRON_FROM);
  for (let t = CRON_FROM + 86_400_000; t <= CRON_FROM + CRON_HORIZON_MS; t += 86_400_000) {
    const cur = offsetMinutes(fmt, t);
    if (cur !== prev) out.push(t);
    prev = cur;
  }
  return out;
}

/** The smallest gap between consecutive occurrences in [from, to), at most CRON_WINDOW_MAX of them. */
function windowGap(schedule: string, tz: string, from: number, to: number): number {
  let prev: number | null = null;
  let min = Infinity;
  let count = 0;
  try {
    for (const due of cronDuesAfter(schedule, tz, new Date(from))) {
      const t = due.getTime();
      if (t >= to || count >= CRON_WINDOW_MAX) break;
      if (prev !== null) min = Math.min(min, t - prev);
      prev = t;
      count++;
    }
  } catch {
    return min; // impossible date such as 31 February
  }
  return min;
}

/**
 * The smallest gap, in ms, between occurrences of a five-field cron
 * expression: from a fixed date, and across each change of the zone's UTC
 * offset within 400 days, where a skipped or repeated hour can bring two
 * occurrences together. Null when it is not a plain five-field expression.
 */
export function cronMinGapMs(schedule: string, tz: string): number | null {
  const fields = schedule.trim().split(/\s+/);
  if (fields.length !== 5 || !fields.every((f) => CRON_FIELD.test(f))) return null;
  try {
    parseCron(schedule);
  } catch {
    return null;
  }
  let min = windowGap(schedule, tz, CRON_FROM, CRON_FROM + CRON_HORIZON_MS);
  for (const t of offsetChanges(tz))
    min = Math.min(min, windowGap(schedule, tz, t - 2 * 86_400_000, t + 2 * 86_400_000));
  return min;
}
