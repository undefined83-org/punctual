// SPDX-License-Identifier: AGPL-3.0-or-later

// What every /api/v1 route shares: errors as the envelope, a parsed body, the zone.

import type { RequestEvent } from '@sveltejs/kit';
import type { z } from 'zod';
import type { Schedule } from '../jobs/schema.ts';
import { rt } from './app.ts';
import { validTimeZone } from './cron-gap.ts';
import { badRequest, errorResponse, HttpErr, jobNotFound } from './httperr.ts';
import { readJobs, type ReadOptions } from './read.ts';
import { scheduleProblem } from './schedule.ts';

/** Maximum JSON body size for API writes; every valid job payload is well under 1 KiB. */
export const MAX_BODY_BYTES = 16_384;

/** Runs a route's work; whatever it throws becomes the error envelope. */
export async function answer(
  event: RequestEvent,
  work: () => Promise<Response>
): Promise<Response> {
  try {
    return await work();
  } catch (err) {
    return errorResponse(err, event.locals.requestId);
  }
}

async function readLimitedText(request: Request, maxBytes: number): Promise<string> {
  const tooLarge = new HttpErr(413, 'invalid_body', 'request body is too large');
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge;
  if (!request.body) {
    const text = await request.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw tooLarge;
    return text;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw tooLarge;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total).toString('utf8');
}

export async function readBody<S extends z.ZodType>(
  request: Request,
  schema: S
): Promise<z.output<S>> {
  const invalid = badRequest('invalid_body', 'the body does not match the schema');
  const raw = await readLimitedText(request, MAX_BODY_BYTES);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw invalid;
  return parsed.data;
}

export function checkSchedule(schedule: Schedule | undefined): void {
  const problem = schedule && scheduleProblem(schedule);
  if (problem) throw badRequest(problem, 'the schedule cannot be used');
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The route's job id; anything but a UUID is no job. */
export function jobId(event: RequestEvent): string {
  const id = event.params.id ?? '';
  if (!UUID.test(id)) throw jobNotFound();
  return id;
}

export function readOptions(url: URL): ReadOptions {
  const zone = url.searchParams.get('tz') ?? 'UTC';
  if (!validTimeZone(zone)) throw badRequest('invalid_time_zone', 'tz is not an IANA zone');
  return { zone, now: new Date(), publicUrl: rt().signIn?.publicUrl ?? '' };
}

/** One job as the contract shapes it. */
export async function oneJob(id: string, options: ReadOptions) {
  const [job] = await readJobs(rt().pool, { ...options, id });
  if (!job) throw jobNotFound();
  return job;
}
