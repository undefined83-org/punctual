// SPDX-License-Identifier: AGPL-3.0-or-later

// The REST contract (SPEC.md): the server builds answers of these shapes and
// the screen parses them.

import { z } from 'zod';

export const GRACE = { min: 60, max: 604_800 } as const;
export const EVERY = { min: 300, max: 31_536_000 } as const;
/** Runs in one page of a job's list. */
export const PAGE = 30;
/** Calendar days in a job's history. */
export const DAYS = 90;

export const schedule = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('every'), seconds: z.int().min(EVERY.min).max(EVERY.max) }),
  z.object({ kind: z.literal('cron'), expr: z.string().max(100), tz: z.string().max(64) })
]);

export const outcome = z.enum(['ok', 'late', 'missed', 'failed', 'unknown']);
export const status = z.enum(['new', 'ok', 'late', 'missed', 'failed', 'paused']);

const instant = z.iso.datetime();

export const run = z.object({
  id: z.string(),
  outcome,
  /** The slot this run answers; null for an extra run. */
  due_at: instant.nullable(),
  started_at: instant.nullable(),
  /** When it checked in; null when it never did. */
  finished_at: instant.nullable(),
  exit_code: z.int().nullable()
});

/** One calendar day: how many runs ended how. A day without runs is left out. */
export const day = z.object({
  date: z.iso.date(),
  ok: z.int(),
  late: z.int(),
  missed: z.int(),
  failed: z.int(),
  unknown: z.int()
});

export const jobOutput = z.object({
  id: z.uuid(),
  name: z.string(),
  schedule,
  grace_seconds: z.int(),
  status,
  created_at: instant,
  /** The open slot; null for a new or a paused job. */
  next_due_at: instant.nullable(),
  /** Due moments from now to 7 days ahead, at most 200, for the time line. */
  upcoming: z.array(instant),
  /**
   * Runs of the last 7 days for the time line, newest first: at most one per outcome and
   * quarter of an hour, so a job that runs every 5 minutes still fills the week.
   */
  runs: z.array(run),
  /** The newest run that is not `unknown`, also when older than 7 days. `status` follows it. */
  last_run: run.nullable(),
  /** The last DAYS calendar days in the asked time zone, oldest first. */
  days: z.array(day),
  /** The address the job calls. */
  checkin_url: z.url(),
  health_url: z.url()
});

export const jobsOutput = z.object({
  jobs: z.array(jobOutput),
  /** False while no alert channel is set. */
  alerts: z.boolean()
});

/** A run in a job's own list. */
export const listedRun = run.extend({
  /** What the job printed was kept; read it at `/runs/{run}/output`. */
  has_output: z.boolean()
});

export const runOutput = z.object({
  /** Secrets are replaced by `[redacted]`. */
  output: z.string(),
  /** Only the end was kept. */
  cut: z.boolean()
});

export const runsOutput = z.object({ runs: z.array(listedRun), next: z.string().nullable() });

export const jobInput = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((s) => !s.includes('\0')),
  schedule,
  grace_seconds: z.int().min(GRACE.min).max(GRACE.max)
});

export const jobPatch = jobInput
  .extend({ paused: z.boolean() })
  .partial()
  .refine((p) => Object.keys(p).length > 0);

export const errorCode = z.enum([
  'unauthorized',
  'forbidden',
  'job_not_found',
  'invalid_body',
  'invalid_schedule',
  'schedule_too_often',
  'invalid_time_zone',
  'alerts_not_configured',
  'alert_not_sent',
  'rate_limited',
  'internal'
]);

export const errorOutput = z.object({
  error: errorCode,
  message: z.string(),
  request_id: z.string()
});

/** Only a run's output answers `output_not_found`, so the other routes' contract stays as it was. */
export const outputMissing = errorOutput.extend({
  error: z.enum(['job_not_found', 'output_not_found'])
});

export type Schedule = z.infer<typeof schedule>;
export type Outcome = z.infer<typeof outcome>;
export type Status = z.infer<typeof status>;
export type Run = z.infer<typeof run>;
export type ListedRun = z.infer<typeof listedRun>;
export type Day = z.infer<typeof day>;
export type Job = z.infer<typeof jobOutput>;
export type JobsOutput = z.infer<typeof jobsOutput>;
export type JobInput = z.infer<typeof jobInput>;
export type JobPatch = z.infer<typeof jobPatch>;
export type ErrorCode = z.infer<typeof errorCode> | z.infer<typeof outputMissing>['error'];
