// SPDX-License-Identifier: AGPL-3.0-or-later

// GET /api/v1/jobs/{id}/runs/{run}/output: what the job printed in that run.

import { answer, jobId } from '#lib/server/api.ts';
import { rt } from '#lib/server/app.ts';
import { outputNotFound } from '#lib/server/httperr.ts';
import { cachedJson } from '#lib/server/json.ts';
import { readRunOutput } from '#lib/server/run-output.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (event) =>
  answer(event, async () => {
    const run = event.params.run;
    const found = /^[0-9]{1,15}$/.test(run)
      ? await readRunOutput(rt().pool, jobId(event), Number(run))
      : null;
    if (!found) throw outputNotFound();
    return cachedJson(event.request, found);
  });
