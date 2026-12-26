// SPDX-License-Identifier: AGPL-3.0-or-later

// GET /health/{job id}, without sign-in: whether a job is fine, for a status page or an uptime
// monitor. 200 while it is, 503 after it failed or was missed. It gives away nothing else.

import { z } from 'zod';
import { rt } from '#lib/server/app.ts';
import { createCheckinGuard } from '#lib/server/checkin-limit.ts';
import { jsonResponse } from '#lib/server/json.ts';
import { log } from '#lib/server/log.ts';
import { readStatus } from '#lib/server/read.ts';
import type { RequestHandler } from './$types';

// One replica answers, so its memory is the whole count.
const guard = createCheckinGuard({ points: 60, durationSeconds: 60 });

const answer = (status: string, code = 200, headers: Record<string, string> = {}) =>
  jsonResponse({ status }, code, { 'Cache-Control': 'no-store', ...headers });

export const GET: RequestHandler = async ({ params, locals }) => {
  const id = z.uuid().safeParse(params.id).data?.toLowerCase();
  if (!id || guard.isKnownUnknown(id)) return answer('not_found', 404);
  const limit = await guard.consume(id);
  if (!limit.allowed) {
    return answer('too_many_requests', 429, { 'Retry-After': String(limit.retryAfterSeconds) });
  }
  try {
    const status = await readStatus(rt().pool, id, new Date());
    if (!status) {
      await guard.markUnknown(id);
      return answer('not_found', 404);
    }
    return answer(status, status === 'failed' || status === 'missed' ? 503 : 200);
  } catch (err) {
    log.error({ err, request_id: locals.requestId }, 'job_health_failed');
    return answer('error', 500);
  }
};
