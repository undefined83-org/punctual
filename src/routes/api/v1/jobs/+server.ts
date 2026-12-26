// SPDX-License-Identifier: AGPL-3.0-or-later

// GET /api/v1/jobs: every job for the screen. POST: adds one.

import { jobInput } from '#lib/jobs/schema.ts';
import { answer, checkSchedule, oneJob, readBody, readOptions } from '#lib/server/api.ts';
import { rt } from '#lib/server/app.ts';
import { addJob } from '#lib/server/edit.ts';
import { cachedJson, jsonResponse } from '#lib/server/json.ts';
import { readJobs } from '#lib/server/read.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) =>
  answer(event, async () => {
    const { pool, alerts } = rt();
    const jobs = await readJobs(pool, readOptions(event.url));
    return cachedJson(event.request, { jobs, alerts: alerts !== null });
  });

export const POST: RequestHandler = (event) =>
  answer(event, async () => {
    const options = readOptions(event.url);
    const input = await readBody(event.request, jobInput);
    checkSchedule(input.schedule);
    const id = await addJob(rt().pool, input);
    return jsonResponse(await oneJob(id, options), 201);
  });
