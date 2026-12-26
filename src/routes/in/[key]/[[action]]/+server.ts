// SPDX-License-Identifier: AGPL-3.0-or-later

// The check-in address: /in/{key}, /in/{key}/start, /in/{key}/fail, /in/{key}/{exit code}.
// The key is the secret, so it never reaches a log line. The body is what the job printed.

import { rt } from '#lib/server/app.ts';
import { knownKey, recordCheckin, recordStart, validKey } from '#lib/server/checkin.ts';
import { createCheckinGuard } from '#lib/server/checkin-limit.ts';
import { log } from '#lib/server/log.ts';
import { cleanOutput, readOutput } from '#lib/server/run-output.ts';
import type { RequestHandler } from './$types';

// One replica answers, so its memory is the whole count.
const guard = createCheckinGuard({ points: 60, durationSeconds: 60 });

const text = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(`${body}\n`, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers
    }
  });

const notFound = () => text('not found', 404);

const checkin: RequestHandler = async ({ params, locals, request }) => {
  const now = new Date();
  const { key, action } = params;
  const code = action !== undefined && /^[0-9]{1,3}$/.test(action) ? Number(action) : null;
  const known = action === undefined || action === 'start' || action === 'fail' || code !== null;
  if (!validKey(key) || !known || (code ?? 0) > 255) return notFound();
  if (guard.isKnownUnknown(key)) return notFound();
  const limit = await guard.consume(key);
  if (!limit.allowed) {
    return text('too many requests', 429, { 'Retry-After': String(limit.retryAfterSeconds) });
  }
  try {
    const { pool, queueAlert } = rt();
    const bad = action === 'fail' || (code ?? 0) !== 0;
    let found: boolean;
    if (action === 'start') {
      found = await recordStart(pool, key, now);
    } else {
      const raw = request.body && (await knownKey(pool, key)) ? await readOutput(request) : null;
      const output = raw && cleanOutput(raw, key);
      found = await recordCheckin(pool, queueAlert, key, now, { bad, exitCode: code, output });
    }
    if (!found) {
      await guard.markUnknown(key);
      return notFound();
    }
    return text('ok');
  } catch (err) {
    log.error({ err, request_id: locals.requestId }, 'checkin_failed');
    return text('error', 500);
  }
};

export const GET = checkin;
export const HEAD = checkin;
export const POST = checkin;
