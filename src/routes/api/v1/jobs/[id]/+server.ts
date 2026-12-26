// SPDX-License-Identifier: AGPL-3.0-or-later

// One job: read, change (also pause and resume) and delete.

import { jobPatch } from '#lib/jobs/schema.ts';
import { answer, checkSchedule, jobId, oneJob, readBody, readOptions } from '#lib/server/api.ts';
import { rt } from '#lib/server/app.ts';
import { changeJob, deleteJob } from '#lib/server/edit.ts';
import { jobNotFound } from '#lib/server/httperr.ts';
import { cachedJson, jsonResponse } from '#lib/server/json.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) =>
  answer(event, async () =>
    cachedJson(event.request, await oneJob(jobId(event), readOptions(event.url)))
  );

export const PATCH: RequestHandler = (event) =>
  answer(event, async () => {
    const id = jobId(event);
    const options = readOptions(event.url);
    const patch = await readBody(event.request, jobPatch);
    checkSchedule(patch.schedule);
    if (!(await changeJob(rt().pool, id, patch, options.now))) throw jobNotFound();
    return jsonResponse(await oneJob(id, options));
  });

export const DELETE: RequestHandler = (event) =>
  answer(event, async () => {
    if (!(await deleteJob(rt().pool, jobId(event)))) throw jobNotFound();
    return new Response(null, { status: 204 });
  });
