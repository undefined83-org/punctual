// SPDX-License-Identifier: AGPL-3.0-or-later

// The OpenAPI document of /api/v1, built from the zod schemas the server and the screen use.

import { z } from 'zod';
import * as contract from '../src/lib/jobs/schema.ts';

/** Named schemas become components, so a job's shape is written once. */
function components(io: 'input' | 'output', named: Record<string, z.ZodType>) {
  const registry = z.registry<{ id: string }>();
  for (const [id, schema] of Object.entries(named)) registry.add(schema, { id });
  const { schemas } = z.toJSONSchema(registry, { target: 'openapi-3.0', io, uri: ref });
  return Object.fromEntries(
    Object.entries(schemas).map(([id, { $schema: _s, $id: _i, id: _d, ...schema }]) => [id, schema])
  );
}

const ref = (id: string) => `#/components/schemas/${id}`;
const outputs = {
  Schedule: contract.schedule,
  Run: contract.run,
  ListedRun: contract.listedRun,
  RunOutput: contract.runOutput,
  Job: contract.jobOutput,
  Jobs: contract.jobsOutput,
  Runs: contract.runsOutput,
  Error: contract.errorOutput,
  OutputMissing: contract.outputMissing
};
const inputs = {
  ScheduleInput: contract.schedule,
  JobInput: contract.jobInput,
  JobPatch: contract.jobPatch
};

const json = (name: keyof typeof outputs | keyof typeof inputs) => ({
  'application/json': { schema: { $ref: ref(name) } }
});

const answer = (description: string, schema?: keyof typeof outputs) => ({
  description,
  ...(schema && { content: json(schema) })
});
const failure = (codes: string) => answer(codes, 'Error');
const body = (schema: keyof typeof inputs) => ({ required: true, content: json(schema) });
const query = (name: string, description: string, schema: object) => ({
  name,
  in: 'query',
  required: false,
  description,
  schema
});

const id = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const tz = query('tz', 'IANA time zone in which `days` counts calendar days.', {
  type: 'string',
  default: 'UTC'
});

/** What every route may answer. */
const common = {
  401: failure('`unauthorized`: no signed-in session.'),
  403: failure('`forbidden`: the request came from another site.'),
  500: failure('`internal`.')
};
const notFound = { 404: failure('`job_not_found`.') };
const badZone = { 400: failure('`invalid_time_zone`.') };
const badInput = {
  400: failure('`invalid_body`, `invalid_schedule`, `schedule_too_often` or `invalid_time_zone`.'),
  413: failure('`invalid_body`: the body is too large.')
};
const unchanged = { 304: answer('Not changed since the ETag in `If-None-Match`.') };

export const paths = {
  '/api/v1/jobs': {
    get: {
      operationId: 'listJobs',
      summary: 'List every job',
      parameters: [tz],
      responses: {
        200: answer('Every job.', 'Jobs'),
        ...unchanged,
        ...badZone,
        ...common
      }
    },
    post: {
      operationId: 'addJob',
      summary: 'Add a job',
      parameters: [tz],
      requestBody: body('JobInput'),
      responses: { 201: answer('The new job.', 'Job'), ...badInput, ...common }
    }
  },
  '/api/v1/jobs/{id}': {
    get: {
      operationId: 'readJob',
      summary: 'Read one job',
      parameters: [id, tz],
      responses: {
        200: answer('The job.', 'Job'),
        ...unchanged,
        ...badZone,
        ...notFound,
        ...common
      }
    },
    patch: {
      operationId: 'changeJob',
      summary: 'Change, pause or resume a job',
      description: 'Changes any fields; `paused` pauses or resumes the job. At least one field.',
      parameters: [id, tz],
      requestBody: body('JobPatch'),
      responses: {
        200: answer('The changed job.', 'Job'),
        ...badInput,
        ...notFound,
        ...common
      }
    },
    delete: {
      operationId: 'deleteJob',
      summary: 'Delete a job and its runs',
      parameters: [id],
      responses: { 204: answer('Deleted, with its runs.'), ...notFound, ...common }
    }
  },
  '/api/v1/jobs/{id}/runs': {
    get: {
      operationId: 'listRuns',
      summary: "List a job's runs",
      parameters: [
        id,
        query('before', 'The `next` of the page before.', {
          type: 'string',
          pattern: '^[0-9]{1,15}$'
        }),
        query('bad', '`1` keeps only `missed`, `late` and `failed`.', { type: 'string' }),
        query('q', 'Keeps only runs whose output contains this text, in any letter case.', {
          type: 'string',
          maxLength: 200
        })
      ],
      responses: {
        200: answer('A page of runs, newest first.', 'Runs'),
        ...unchanged,
        400: failure('`invalid_body`: `before` is not a run id, or `q` is too long.'),
        ...notFound,
        ...common
      }
    }
  },
  '/api/v1/jobs/{id}/runs/{run}/output': {
    get: {
      operationId: 'readRunOutput',
      summary: 'Read what the job printed in a run',
      parameters: [
        id,
        {
          name: 'run',
          in: 'path',
          required: true,
          schema: { type: 'string', pattern: '^[0-9]{1,15}$' }
        }
      ],
      responses: {
        200: answer('The output, without secrets.', 'RunOutput'),
        ...unchanged,
        404: answer(
          '`job_not_found`, or `output_not_found`: the run kept no output.',
          'OutputMissing'
        ),
        ...common
      }
    }
  },
  '/api/v1/alerts/test': {
    post: {
      operationId: 'sendTestAlert',
      summary: 'Send a test alert',
      responses: {
        204: answer('Sent.'),
        409: failure('`alerts_not_configured`.'),
        502: failure('`alert_not_sent`.'),
        ...common
      }
    }
  }
};

export const openapi = () => ({
  openapi: '3.0.3',
  info: {
    title: 'Punctual',
    version: '1',
    license: { name: 'AGPL-3.0-or-later', url: 'https://www.gnu.org/licenses/agpl-3.0.html' },
    description: 'Written by `pnpm generate` from src/lib/jobs/schema.ts. Do not edit by hand.'
  },
  servers: [{ url: '/' }],
  security: [{ session: [] }],
  paths,
  components: {
    securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: '__Host-punctual-session' } },
    schemas: { ...components('output', outputs), ...components('input', inputs) }
  }
});
