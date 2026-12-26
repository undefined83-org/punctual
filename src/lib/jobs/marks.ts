// SPDX-License-Identifier: AGPL-3.0-or-later

// What the time line draws: marks with a position in percent, where marks that would
// overlap become one that keeps the worst outcome.

import { lastDays } from '#lib/dates.ts';
import { DAYS, type Day, type Job, type Outcome } from './schema';

export type Kind = Outcome | 'due';
export interface Mark {
  at: number;
  kind: Kind;
  /** Percent of the range. */
  x: number;
}
export interface Span {
  from: number;
  to: number;
}

const HOUR = 3_600_000;
const WORST: Kind[] = ['failed', 'missed', 'late', 'unknown', 'ok', 'due'];

export const spanOf = (range: 'day' | 'week', now: Date): Span =>
  range === 'day'
    ? { from: now.getTime() - 18 * HOUR, to: now.getTime() + 6 * HOUR }
    : { from: now.getTime() - 168 * HOUR, to: now.getTime() + 24 * HOUR };

export const position = (at: number, s: Span) => ((at - s.from) / (s.to - s.from)) * 100;

/** Marks at least `gap` percent apart, oldest first. */
export function marksOf(
  job: Pick<Job, 'runs' | 'upcoming' | 'status' | 'next_due_at'>,
  span: Span,
  gap: number
): Mark[] {
  const all: { at: number; kind: Kind }[] = job.runs.flatMap((r) => {
    const at = r.due_at ?? r.finished_at;
    return at ? [{ at: Date.parse(at), kind: r.outcome }] : [];
  });
  if (job.status === 'late' && job.next_due_at) {
    all.push({ at: Date.parse(job.next_due_at), kind: 'late' });
  }
  for (const due of job.upcoming) all.push({ at: Date.parse(due), kind: 'due' });

  const marks: Mark[] = [];
  let start = -Infinity;
  for (const e of all.sort((a, b) => a.at - b.at)) {
    if (e.at < span.from || e.at > span.to) continue;
    const mark = { ...e, x: position(e.at, span) };
    const last = marks.at(-1);
    if (!last || mark.x - start >= gap) {
      marks.push(mark);
      start = mark.x;
    } else if (WORST.indexOf(mark.kind) < WORST.indexOf(last.kind)) {
      // It stands where the group starts, so it never covers the next mark.
      marks[marks.length - 1] = { ...mark, x: start };
    }
  }
  return marks;
}

export interface DayCell {
  date: string;
  /** Null for a day without runs. */
  day: Day | null;
  worst: Outcome | null;
}

export const isProblem = (o: Outcome | null) => o === 'missed' || o === 'failed' || o === 'late';

/** One cell per calendar day of the history, oldest first. */
export function dayCells(days: Day[], now: Date, zone: string): DayCell[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  return lastDays(now, zone, DAYS).map((date) => {
    const day = byDate.get(date) ?? null;
    const worst = day && (WORST.find((k) => k !== 'due' && day[k] > 0) as Outcome | undefined);
    return { date, day, worst: worst ?? null };
  });
}
