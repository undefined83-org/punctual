// SPDX-License-Identifier: AGPL-3.0-or-later

// Typed calls to the REST API. The browser sends the session cookie and, on
// writes, the Origin header the server's CSRF check reads. A non-2xx answer
// throws ApiHttpError with the server's code; a 2xx body is parsed with its
// route's schema.

import { z } from 'zod';
import {
  jobOutput,
  jobsOutput,
  runOutput,
  runsOutput,
  type JobInput,
  type JobPatch
} from '#lib/jobs/schema.ts';

export class ApiHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string
  ) {
    super(`${status} ${code}`);
    this.name = 'ApiHttpError';
  }
}

const errorBody = z.object({ error: z.string() });

/** The error code of a failed answer; a proxy's HTML or truncated error page has none. */
export async function errorCode(res: Response): Promise<string> {
  if (!res.headers.get('content-type')?.includes('application/json')) return 'error';
  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    return 'error';
  }
  const body = errorBody.safeParse(raw);
  return body.success ? body.data.error : 'error';
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  const res = await fetch(`/api/v1${path}`, { ...init, headers, credentials: 'same-origin' });
  if (!res.ok) throw new ApiHttpError(res.status, await errorCode(res));
  return res;
}

async function read<S extends z.ZodType>(
  path: string,
  schema: S,
  init?: RequestInit
): Promise<z.output<S>> {
  return schema.parse(await (await call(path, init)).json());
}

const jobPath = (id: string) => `/jobs/${encodeURIComponent(id)}`;

export const api = {
  jobs: (zone: string, signal?: AbortSignal) =>
    read(`/jobs?${new URLSearchParams({ tz: zone })}`, jobsOutput, { signal }),

  runs: (
    id: string,
    { bad, before, find }: { bad: boolean; before: string | null; find: string },
    signal?: AbortSignal
  ) => {
    const query = new URLSearchParams();
    if (before) query.set('before', before);
    if (bad) query.set('bad', '1');
    if (find) query.set('q', find);
    return read(`${jobPath(id)}/runs?${query}`, runsOutput, { signal });
  },

  output: (id: string, run: string, signal?: AbortSignal) =>
    read(`${jobPath(id)}/runs/${run}/output`, runOutput, { signal }),

  add: (zone: string, input: JobInput) =>
    read(`/jobs?${new URLSearchParams({ tz: zone })}`, jobOutput, {
      method: 'POST',
      body: JSON.stringify(input)
    }),

  change: (id: string, zone: string, patch: JobPatch) =>
    read(`${jobPath(id)}?${new URLSearchParams({ tz: zone })}`, jobOutput, {
      method: 'PATCH',
      body: JSON.stringify(patch)
    }),

  remove: async (id: string) => {
    await call(jobPath(id), { method: 'DELETE' });
  },

  testAlert: async () => {
    await call('/alerts/test', { method: 'POST' });
  }
};
