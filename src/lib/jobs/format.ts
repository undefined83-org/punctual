// SPDX-License-Identifier: AGPL-3.0-or-later

// Times and lengths of time as the screen shows them, in the page's language
// and the browser's time zone.

import { browserZone, daysFromToday, middayOf } from '#lib/dates.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

function format(at: Date, zone: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(getLocale(), { ...options, timeZone: zone }).format(at);
}

/** "03:30". */
export const clock = (at: Date | string, zone = browserZone()) =>
  format(new Date(at), zone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "21 Dec". */
export const shortDate = (at: Date | string, zone = browserZone()) =>
  format(new Date(at), zone, { day: 'numeric', month: 'short' });

/** "Mon". */
export const shortWeekday = (at: Date, zone = browserZone()) =>
  format(at, zone, { weekday: 'short' });

/** "Oct". */
export const shortMonth = (at: Date, zone = browserZone()) => format(at, zone, { month: 'short' });

/** "Monday 21 December" for a YYYY-MM-DD day. */
export const longDay = (date: string, zone = browserZone()) =>
  format(middayOf(date, zone), zone, { weekday: 'long', day: 'numeric', month: 'long' });

/** "Today 03:30", "Yesterday 03:30", "Tomorrow 03:30", "21 Dec 03:30". */
export function moment(at: Date | string, now: Date, zone = browserZone()): string {
  const time = clock(at, zone);
  const days = daysFromToday(new Date(at), now, zone);
  if (days === 0) return m.today_at({ time });
  if (days === -1) return m.yesterday_at({ time });
  if (days === 1) return m.tomorrow_at({ time });
  return m.date_at({ date: shortDate(at, zone), time });
}

/** The same inside a sentence: "03:30" today, "21 Dec 03:30" otherwise. */
export function momentIn(at: Date | string, now: Date, zone = browserZone()): string {
  const time = clock(at, zone);
  return daysFromToday(new Date(at), now, zone) === 0
    ? time
    : m.date_at({ date: shortDate(at, zone), time });
}

const unit = (value: number, name: string, display: 'short' | 'long') =>
  new Intl.NumberFormat(getLocale(), { style: 'unit', unit: name, unitDisplay: display }).format(
    value
  );

/**
 * A length of time in at most two units: "48 sec", "18 min", "7 hr 10 min", "2 days 3 hr".
 * `long` spells the units out for screen readers and sentences.
 */
export function span(seconds: number, display: 'short' | 'long' = 'short'): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return unit(s, 'second', display);
  const minutes = Math.round(s / 60);
  if (minutes < 60) return unit(minutes, 'minute', display);
  const parts: string[] = [];
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days > 0) parts.push(unit(days, 'day', display));
  if (hours > 0) parts.push(unit(hours, 'hour', display));
  if (days === 0 && rest > 0) parts.push(unit(rest, 'minute', display));
  return new Intl.ListFormat(getLocale(), { type: 'unit', style: 'narrow' }).format(parts);
}

/** Seconds from one moment to another, or null while one is unknown. */
export function seconds(from: string | null, to: string | null): number | null {
  if (from === null || to === null) return null;
  return Math.max(0, (new Date(to).getTime() - new Date(from).getTime()) / 1000);
}

/** How far from its due moment something happened: "on time", "4 min after due", "20 sec before due". */
export function drift(due: string, at: string): string {
  const s = Math.round((new Date(at).getTime() - new Date(due).getTime()) / 1000);
  if (s === 0) return m.drift_none();
  return s > 0 ? m.drift_after({ span: span(s) }) : m.drift_before({ span: span(-s) });
}

/** A whole number in the page's language. */
export const count = (n: number) => new Intl.NumberFormat(getLocale()).format(n);
