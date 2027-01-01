// SPDX-License-Identifier: AGPL-3.0-or-later

// GET /api/v1/jobs/{id}/runs?before=ID&bad=1&q=TEXT: a page of runs, newest first.

import { answer, jobId } from '#lib/server/api.ts';
import { rt } from '#lib/server/app.ts';
import { badRequest, jobNotFound } from '#lib/server/httperr.ts';
import { cachedJson } from '#lib/server/json.ts';
import { readRuns } from '#lib/server/read.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) =>
  answer(event, async () => {
    const before = event.url.searchParams.get('before');
    if (before !== null && !/^[0-9]{1,15}$/.test(before)) {
      throw badRequest('invalid_body', 'before is not a run id');
    }
    const find = event.url.searchParams.get('q') ?? '';
    if (find.length > 200 || find.includes('\0')) {
      throw badRequest('invalid_body', 'q is invalid or longer than 200 characters');
    }
    const page = await readRuns(rt().pool, jobId(event), {
      before: before === null ? null : Number(before),
      bad: event.url.searchParams.get('bad') === '1',
      find: find || undefined
    });
    if (!page) throw jobNotFound();
    return cachedJson(event.request, page);
  });
