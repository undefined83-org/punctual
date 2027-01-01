// SPDX-License-Identifier: AGPL-3.0-or-later

// DST-safe five-field cron occurrence iterator over IANA time zones.
// Uses cron-parser only to parse field sets, then resolves each matching local
// calendar day via Intl.DateTimeFormat so half-hour and full-hour DST shifts
// never throw, skip days, or emit duplicate daily slots.

import { CronExpressionParser } from 'cron-parser';
import { LRUCache } from 'lru-cache';

const HOUR_MS = 3_600_000;
const MAX_SEARCH_YEARS = 40;

export interface ParsedCron {
  minutes: number[];
  hours: number[];
  dom: Set<number>;
  domWild: boolean;
  months: number[];
  dow: Set<number>;
  dowWild: boolean;
  everyHour: boolean;
}

const parsedCache = new LRUCache<string, ParsedCron>({ max: 500 });
const partsFormats = new LRUCache<string, Intl.DateTimeFormat>({ max: 100 });

export function parseCron(expr: string): ParsedCron {
  const cached = parsedCache.get(expr);
  if (cached) return cached;
  const { fields } = CronExpressionParser.parse(expr, { tz: 'UTC', strict: false });
  const parsed: ParsedCron = {
    minutes: [...fields.minute.values],
    hours: [...fields.hour.values],
    dom: new Set(fields.dayOfMonth.values.flatMap((v) => (typeof v === 'number' ? [v] : []))),
    domWild: fields.dayOfMonth.isWildcard,
    months: [...fields.month.values],
    dow: new Set(fields.dayOfWeek.values.flatMap((d) => (typeof d === 'number' ? [d % 7] : []))),
    dowWild: fields.dayOfWeek.isWildcard,
    everyHour: fields.hour.values.length === 24
  };
  parsedCache.set(expr, parsed);
  return parsed;
}

function partsFormat(tz: string): Intl.DateTimeFormat {
  let fmt = partsFormats.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });
    partsFormats.set(tz, fmt);
  }
  return fmt;
}

interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function localAt(tz: string, ms: number): LocalDateTime {
  const parts = partsFormat(tz).formatToParts(ms);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value) % 24;
    else if (p.type === 'minute') minute = Number(p.value);
    else if (p.type === 'second') second = Number(p.value);
  }
  return { year, month, day, hour, minute, second };
}

function offsetMs(tz: string, ms: number): number {
  const p = localAt(tz, ms);
  const wholeSec = Math.floor(ms / 1000) * 1000;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - wholeSec;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function matchesDay(p: ParsedCron, year: number, month: number, day: number): boolean {
  const domMatch = p.dom.has(day);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const dowMatch = p.dow.has(dow);
  if (!p.domWild && !p.dowWild) return domMatch || dowMatch;
  if (!p.domWild) return domMatch;
  if (!p.dowWild) return dowMatch;
  return true;
}

/**
 * Resolves local wall-clock (Y-M-D H:m:00) in `tz` to UTC epoch milliseconds:
 * - Unambiguous: [u]
 * - Repeated (fall-back): [uEarlier, uLater] when everyHour, else [uEarlier]
 * - Skipped (spring-forward): [] when everyHour, else [uShifted] (shifted by the DST jump)
 */
function resolveWallClock(
  tz: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  everyHour: boolean,
  oEarlier: number,
  oLater: number
): number[] {
  const wallUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const u1 = wallUtc - oEarlier;
  const u2 = wallUtc - oLater;
  const hit1 = offsetMs(tz, u1) === oEarlier;
  if (oEarlier > oLater) {
    const hit2 = offsetMs(tz, u2) === oLater;
    if (hit1 && hit2) return everyHour ? [u1, u2] : [u1];
    if (hit1) return [u1];
    if (hit2) return [u2];
    return [u1];
  }
  if (hit1) return [u1];
  if (offsetMs(tz, u2) === oLater) return [u2];
  return everyHour ? [] : [u1];
}

function dayFirings(p: ParsedCron, tz: string, year: number, month: number, day: number): number[] {
  const noonUtc = Date.UTC(year, month - 1, day, 12, 0, 0);
  const approxNoon = noonUtc - offsetMs(tz, noonUtc);
  const oStart = offsetMs(tz, approxNoon - 15 * HOUR_MS);
  const oEnd = offsetMs(tz, approxNoon + 15 * HOUR_MS);
  if (oStart === oEnd) {
    const out: number[] = [];
    for (const h of p.hours) {
      for (const m of p.minutes) {
        out.push(Date.UTC(year, month - 1, day, h, m, 0) - oStart);
      }
    }
    return out;
  }
  const out: number[] = [];
  for (const h of p.hours) {
    for (const m of p.minutes) {
      for (const u of resolveWallClock(tz, year, month, day, h, m, p.everyHour, oStart, oEnd)) {
        out.push(u);
      }
    }
  }
  out.sort((a, b) => a - b);
  return out.filter((v, i) => i === 0 || v !== out[i - 1]);
}

/** Every due moment of a five-field cron expression after `t`, in ascending order. */
export function* cronDuesAfter(expr: string, tz: string, t: Date): Generator<Date, never> {
  const p = parseCron(expr);
  const tMs = t.getTime();
  // Start one local day earlier so a midnight-crossing DST shift is never missed.
  const start = localAt(tz, tMs - 24 * HOUR_MS);
  let { year, month, day } = start;
  let lastYieldYear = year;

  for (;;) {
    if (year - lastYieldYear > MAX_SEARCH_YEARS) {
      throw new Error('Invalid expression, no matching date');
    }
    const nextMonth = p.months.find((m) => m >= month);
    if (nextMonth === undefined) {
      year++;
      month = p.months[0];
      day = 1;
      continue;
    }
    if (nextMonth !== month) {
      month = nextMonth;
      day = 1;
      continue;
    }
    const maxDay = daysInMonth(year, month);
    if (day > maxDay) {
      month++;
      if (month > 12) {
        year++;
        month = 1;
      }
      day = 1;
      continue;
    }
    if (matchesDay(p, year, month, day)) {
      for (const u of dayFirings(p, tz, year, month, day)) {
        if (u > tMs) {
          lastYieldYear = year;
          yield new Date(u);
        }
      }
    }
    day++;
  }
}
