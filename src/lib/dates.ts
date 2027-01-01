// SPDX-License-Identifier: AGPL-3.0-or-later

// The one place that chooses native Temporal or the polyfill, and the
// calendar-day helpers built on it.

import { Temporal as Polyfill } from 'temporal-polyfill';

const Temporal: typeof Polyfill =
  (globalThis as { Temporal?: typeof Polyfill }).Temporal ?? Polyfill;

/** The IANA zone of the browser. */
export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const zoned = (at: Date, zone: string) =>
  Temporal.Instant.fromEpochMilliseconds(at.getTime()).toZonedDateTimeISO(zone);

/** The calendar day of a moment in `zone`, as YYYY-MM-DD. */
export const dayOf = (at: Date, zone: string) => zoned(at, zone).toPlainDate().toString();

/** Calendar days from the day of `now` to the day of `at`: 0 today, -1 yesterday, 1 tomorrow. */
export const daysFromToday = (at: Date, now: Date, zone: string) =>
  Temporal.PlainDate.from(dayOf(now, zone)).until(Temporal.PlainDate.from(dayOf(at, zone))).days;

/** The last `count` calendar days in `zone` up to today, oldest first, as YYYY-MM-DD. */
export function lastDays(now: Date, zone: string, count: number): string[] {
  const today = Temporal.PlainDate.from(dayOf(now, zone));
  return Array.from({ length: count }, (_, i) =>
    today.subtract({ days: count - 1 - i }).toString()
  );
}

/** ISO weekday of a YYYY-MM-DD day: 1 Monday to 7 Sunday. */
export const weekdayOf = (date: string) => Temporal.PlainDate.from(date).dayOfWeek;

/** Whether the YYYY-MM-DD day is the first of its month. */
export const isFirstOfMonth = (date: string) => Temporal.PlainDate.from(date).day === 1;

/** Midday of a YYYY-MM-DD day in `zone`, to format the day with Intl. */
export const middayOf = (date: string, zone: string) =>
  new Date(
    Temporal.PlainDate.from(date)
      .toZonedDateTime({ timeZone: zone, plainTime: '12:00' })
      .toInstant().epochMilliseconds
  );

/** Moments between `from` and `to` whose wall-clock hour in `zone` is a multiple of `step` (minute 0). */
export function hourTicks(from: Date, to: Date, zone: string, step: number): Date[] {
  const ticks: Date[] = [];
  let t = zoned(from, zone).round({ smallestUnit: 'hour', roundingMode: 'ceil' });
  const end = to.getTime();
  while (t.epochMilliseconds <= end) {
    if (t.minute !== 0) {
      t = t.round({ smallestUnit: 'hour', roundingMode: 'ceil' });
      continue;
    }
    if (t.hour % step === 0) ticks.push(new Date(t.epochMilliseconds));
    t = t.add({ hours: 1 });
  }
  return ticks;
}

/** Midnights in `zone` between `from` and `to`. */
export function dayStarts(from: Date, to: Date, zone: string): Date[] {
  const starts: Date[] = [];
  let day = Temporal.PlainDate.from(dayOf(from, zone));
  for (;;) {
    const start = day.toZonedDateTime({ timeZone: zone }).epochMilliseconds;
    if (start > to.getTime()) return starts;
    if (start >= from.getTime()) starts.push(new Date(start));
    day = day.add({ days: 1 });
  }
}

/** Whether `zone` is an IANA zone this browser knows. */
export function isZone(zone: string): boolean {
  try {
    Temporal.Now.instant().toZonedDateTimeISO(zone);
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}
