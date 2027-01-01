// SPDX-License-Identifier: AGPL-3.0-or-later

// The built server with its worker, a real Postgres and a local stand-in for the push service.

import { readFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { json } from 'node:stream/consumers';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  jobOutput,
  jobsOutput,
  runOutput,
  runsOutput,
  type Job
} from '../../src/lib/jobs/schema.ts';
import { spin, type Postgres } from './fixtures/postgres.ts';
import { startServer, type TestServer } from './fixtures/server.ts';
import { CONFIG, operatorCookie, SIGN_IN_ENV } from './fixtures/sign-in.ts';

interface Sent {
  title: string;
  body: string;
  link: string;
  idempotencyKey: string;
}

let pg: Postgres;
let server: TestServer;
let push: Server;
let ntfy: Server;
const topic: string[] = [];
let cookie: string;
const sent: Sent[] = [];
let refuse = 0;
const keys: string[] = [];

beforeAll(async () => {
  pg = await spin();
  cookie = await operatorCookie(pg.pool);
  push = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const message: Sent = JSON.parse(body);
      keys.push(message.idempotencyKey);
      if (refuse > 0) {
        refuse--;
        res.writeHead(503).end();
        return;
      }
      sent.push(message);
      res.end('{}');
    });
  });
  await new Promise<void>((done) => push.listen(0, '127.0.0.1', done));
  ntfy = createServer(async (req, res) => {
    topic.push(((await json(req)) as { title: string }).title);
    res.end('{}');
  });
  await new Promise<void>((done) => ntfy.listen(0, '127.0.0.1', done));
  server = await startServer(pg.url, {
    ...SIGN_IN_ENV,
    PUNCTUAL_WORKER: 'true',
    PUNCTUAL_LOG_LEVEL: 'debug',
    PUNCTUAL_PUSH_URL: `http://127.0.0.1:${(push.address() as AddressInfo).port}`,
    PUNCTUAL_PUSH_TOKEN: 'test',
    PUNCTUAL_NTFY_URL: `http://127.0.0.1:${(ntfy.address() as AddressInfo).port}/jobs`
  });
});
afterAll(async () => {
  await server?.stop();
  push?.close();
  ntfy?.close();
  await pg?.pool.end();
});

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`${server.url}/api/v1${path}`, {
    method,
    headers: { cookie, origin: CONFIG.publicUrl, ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
const input = { name: 'Backup', schedule: { kind: 'every', seconds: 3600 }, grace_seconds: 600 };
const add = async (): Promise<Job> =>
  jobOutput.parse(await (await call('POST', '/jobs', input)).json());
/** Sends exactly these headers; fetch would add a Content-Type to a text body. */
const send = (method: string, url: string, headers: Record<string, string>, body?: string) =>
  new Promise<{ status?: number; text: string }>((resolve, reject) => {
    const req = request(url, { method, headers }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
const keyOf = (job: Job) => new URL(job.checkin_url).pathname;
const code = async (res: Response) => ((await res.json()) as { error: string }).error;

it('serves pages that may run only their own scripts, and keeps other answers out of caches', async () => {
  const page = await fetch(server.url);
  const policy = page.headers.get('content-security-policy') ?? '';
  const nonce = /script-src [^;]*'nonce-([^']+)'/.exec(policy)?.[1];
  expect(nonce).toBeTruthy();
  const inline = (await page.text()).match(/<script(?![^>]*\ssrc=)[^>]*>/g) ?? [];
  expect(inline.length).toBeGreaterThanOrEqual(2); // the theme script and SvelteKit's start
  for (const tag of inline) expect(tag).toContain(`nonce="${nonce}"`);
  const probe = await fetch(`${server.url}/healthz`);
  expect(probe.headers.get('cache-control')).toBe('no-store');
  expect(probe.headers.get('content-security-policy')).toContain("default-src 'none'");
});

it('gives its wrapper to anyone, as the file it is', async () => {
  const res = await fetch(`${server.url}/punctual.sh`);
  expect(res.status).toBe(200);
  expect(await res.text()).toBe(readFileSync('static/punctual.sh', 'utf8'));
});

it('adds, lists, changes and deletes a job, and answers 304 while nothing changed', async () => {
  const job = await add();
  expect(job).toMatchObject({
    name: 'Backup',
    status: 'new',
    next_due_at: null,
    runs: [],
    days: []
  });
  expect(job.checkin_url).toMatch(/^https:\/\/app\.example\/in\/[A-Za-z0-9_-]{22}$/);
  const list = await call('GET', '/jobs?tz=Asia/Jerusalem');
  expect(jobsOutput.parse(await list.json())).toMatchObject({
    alerts: true,
    jobs: [{ id: job.id }]
  });
  const again = { 'if-none-match': list.headers.get('etag') ?? '' };
  expect((await call('GET', '/jobs?tz=Asia/Jerusalem', undefined, again)).status).toBe(304);

  const paused = jobOutput.parse(
    await (await call('PATCH', `/jobs/${job.id}`, { paused: true })).json()
  );
  expect(paused.status).toBe('paused');
  expect((await call('GET', '/jobs?tz=Asia/Jerusalem', undefined, again)).status).toBe(200);
  expect((await call('DELETE', `/jobs/${job.id}`)).status).toBe(204);
  expect((await fetch(server.url + keyOf(job))).status).toBe(404);
  for (const [method, path] of [
    ['GET', ''],
    ['PATCH', ''],
    ['DELETE', ''],
    ['GET', '/runs']
  ]) {
    const res = await call(
      method,
      `/jobs/${job.id}${path}`,
      method === 'PATCH' ? { name: 'x' } : undefined
    );
    expect([res.status, await code(res)]).toEqual([404, 'job_not_found']);
  }
});

it('says which part of a request is wrong', async () => {
  const cron = (expr: string, tz = 'UTC') => ({ ...input, schedule: { kind: 'cron', expr, tz } });
  for (const [body, want] of [
    [{ ...input, name: '  ' }, 'invalid_body'],
    [{ ...input, name: 'Backup\0x' }, 'invalid_body'],
    [{ ...input, grace_seconds: 5 }, 'invalid_body'],
    [cron('0 0 31 2 *'), 'invalid_schedule'],
    [cron('* * * * *'), 'schedule_too_often'],
    [cron('0 3 * * *', 'Mars/Base'), 'invalid_time_zone']
  ] as const) {
    const res = await call('POST', '/jobs', body);
    expect([res.status, await code(res)]).toEqual([400, want]);
  }
  const job = await add();
  const badPatch = await call('PATCH', `/jobs/${job.id}`, { name: 'Bad\0name' });
  expect([badPatch.status, await code(badPatch)]).toEqual([400, 'invalid_body']);
  const badSearch = await call('GET', `/jobs/${job.id}/runs?q=%00`);
  expect([badSearch.status, await code(badSearch)]).toEqual([400, 'invalid_body']);
  expect(await code(await call('GET', '/jobs?tz=Nowhere'))).toBe('invalid_time_zone');
  expect(await code(await call('GET', '/jobs/not-a-uuid'))).toBe('job_not_found');
});

it('takes check-ins by any method and form, and keeps the key out of its log', async () => {
  const job = await add();
  const url = server.url + keyOf(job);
  const start = await fetch(`${url}/start`);
  expect([start.status, await start.text()]).toEqual([200, 'ok\n']);
  // What `curl -d` sends: a form from nowhere.
  const form = { method: 'POST', body: new URLSearchParams({ size: '3' }) };
  expect((await fetch(url, form)).status).toBe(200);
  expect((await fetch(url, { method: 'HEAD' })).status).toBe(200);
  expect((await fetch(`${url}/0`)).status).toBe(200);
  for (const bad of [
    `${url}/256`,
    `${url}/later`,
    `${server.url}/in/${'x'.repeat(22)}`,
    `${server.url}/in/x`
  ]) {
    expect((await fetch(bad)).status).toBe(404);
  }
  const page = await (await call('GET', `/jobs/${job.id}/runs`)).json();
  const { runs } = runsOutput.parse(page);
  expect(runs.map((r) => r.outcome)).toEqual(['ok', 'ok', 'ok']);
  expect(runs[2].started_at).not.toBeNull();
  await vi.waitFor(() => expect(server.output()).toContain('worker_started'));
  expect(server.output()).not.toContain(keyOf(job).split('/')[2]);
});

it('limits check-ins per key', async () => {
  const [busy, other] = [await add(), await add()];
  const statuses: number[] = [];
  for (let i = 0; i < 61; i++)
    statuses.push((await fetch(`${server.url}${keyOf(busy)}/start`)).status);
  expect(statuses.filter((s) => s === 200)).toHaveLength(60);
  const limited = await fetch(server.url + keyOf(busy));
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  expect((await fetch(server.url + keyOf(other))).status).toBe(200);
});

it('sends a failure to the phone once, after the channel first refused it', async () => {
  const job = await add();
  refuse = 1;
  keys.length = 0;
  await pg.pool.query("UPDATE pgboss.queue SET retry_delay = 1 WHERE name = 'alert-send'");
  topic.length = 0;
  await fetch(`${server.url}${keyOf(job)}/3`);
  await fetch(`${server.url}${keyOf(job)}/fail`);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 45_000, interval: 200 });
  expect(sent[0]).toMatchObject({
    title: 'Backup failed',
    link: `${CONFIG.publicUrl}/?job=${job.id}`
  });
  expect(keys).toEqual([sent[0].idempotencyKey, sent[0].idempotencyKey]);
  // The other channel took it at the first try, and is not asked again.
  expect(topic).toEqual(['Backup failed']);
});

it('sends a test alert at once, and says when the channel refuses it', async () => {
  const before = sent.length;
  expect((await call('POST', '/alerts/test')).status).toBe(204);
  expect(sent).toHaveLength(before + 1);
  refuse = 1;
  const res = await call('POST', '/alerts/test');
  expect([res.status, await code(res)]).toEqual([502, 'alert_not_sent']);
});

it('takes a check-in whatever its body and headers, from any origin', async () => {
  const job = await add();
  const url = server.url + keyOf(job);
  const form = 'application/x-www-form-urlencoded';
  const other = { origin: 'https://other.example' };
  const variants: [method: string, headers: Record<string, string>, body?: string][] = [
    ['GET', {}],
    ['HEAD', {}],
    ['POST', {}], // `curl -X POST` and `wget --method=POST`: no body, Content-Type or Origin
    ['POST', { 'content-type': form }, 'size=3'],
    ['POST', { 'content-type': 'text/plain' }, 'done'],
    ['POST', { 'content-type': 'multipart/form-data; boundary=x' }, '--x--\r\n'],
    ['POST', { 'content-type': 'application/json' }, '{}'],
    ['POST', {}, 'a body without a type'],
    ['POST', other],
    ['POST', { ...other, 'content-type': form }, 'size=3']
  ];
  for (const path of ['', '/start', '/fail', '/0', '/3']) {
    for (const [method, headers, body] of variants) {
      const res = await send(method, url + path, headers, body);
      expect([path, method, headers, res.status, res.text]).toEqual([
        path,
        method,
        headers,
        200,
        method === 'HEAD' ? '' : 'ok\n'
      ]);
    }
  }
});

it('refuses changes from another site, and those that do not say where they come from', async () => {
  const job = await add();
  const from = { cookie, 'content-type': 'text/plain' };
  for (const headers of [{ cookie }, from, { ...from, origin: 'https://other.example' }]) {
    for (const [method, path] of [
      ['POST', '/api/v1/jobs'],
      ['PATCH', `/api/v1/jobs/${job.id}`],
      ['DELETE', `/api/v1/jobs/${job.id}`],
      ['POST', '/api/v1/alerts/test'],
      ['POST', '/auth/logout']
    ]) {
      expect([method, path, (await send(method, server.url + path, headers)).status]).toEqual([
        method,
        path,
        403
      ]);
    }
  }
  expect((await call('GET', `/jobs/${job.id}`)).status).toBe(200);
});

it('does not start with a setting it does not know', async () => {
  const start = startServer(pg.url, { PUNCTUAL_TIMEZONE: 'Europe/Paris' });
  await expect(start).rejects.toThrow(/exited with 1 .*PUNCTUAL_TIMEZONE: unknown setting/s);
});

it('keeps what a job printed, without secrets, and finds a run by it', async () => {
  const job = await add();
  const url = server.url + keyOf(job);
  const key = keyOf(job).split('/')[2];
  const outputOf = (run: string) => call('GET', `/jobs/${job.id}/runs/${run}/output`);
  const list = async (query = '') =>
    runsOutput.parse(await (await call('GET', `/jobs/${job.id}/runs${query}`)).json()).runs;

  await fetch(`${url}/start`, { method: 'POST', body: 'a start signal keeps no output' });
  await fetch(`${url}/0`, { method: 'POST', body: 'copied 12 files' });
  const printed = [
    '\u001b[31mDisk FULL\u001b[0m',
    `curl https://app.example/in/${key}`,
    `DB_PASSWORD=${['very', 'secret', '99'].join('-')}`,
    'nul\0 end\r\n'
  ].join('\n');
  await fetch(`${url}/2`, { method: 'POST', body: printed });
  await fetch(url);

  const runs = await list();
  expect(runs.map((r) => [r.outcome, r.has_output])).toEqual([
    ['ok', false],
    ['failed', true],
    ['ok', true]
  ]);
  const res = await outputOf(runs[1].id);
  expect(runOutput.parse(await res.json())).toEqual({
    output: 'Disk FULL\ncurl https://app.example/in/[redacted]\nDB_PASSWORD=[redacted]\nnul end',
    cut: false
  });
  const again = await call('GET', `/jobs/${job.id}/runs/${runs[1].id}/output`, undefined, {
    'if-none-match': res.headers.get('etag') ?? ''
  });
  expect(again.status).toBe(304);
  expect((await list('?q=disk%20full')).map((r) => r.id)).toEqual([runs[1].id]);
  expect(await list('?q=100%25')).toEqual([]);
  expect(await code(await call('GET', `/jobs/${job.id}/runs?q=${'x'.repeat(201)}`))).toBe(
    'invalid_body'
  );
  const other = await add();
  for (const path of [
    `/jobs/${job.id}/runs/${runs[0].id}/output`,
    `/jobs/${other.id}/runs/${runs[1].id}/output`,
    `/jobs/${job.id}/runs/x/output`
  ]) {
    const missing = await call('GET', path);
    expect([missing.status, await code(missing)]).toEqual([404, 'output_not_found']);
  }
  const anonymous = await fetch(`${server.url}/api/v1/jobs/${job.id}/runs/${runs[1].id}/output`);
  expect(anonymous.status).toBe(401);
});

it('keeps the end of a long output, and records the check-in whatever becomes of the body', async () => {
  const job = await add();
  const url = server.url + keyOf(job);
  const newest = async () =>
    runsOutput.parse(await (await call('GET', `/jobs/${job.id}/runs`)).json()).runs[0];
  await fetch(url, { method: 'POST', body: `first${'x'.repeat(200_000)}last` });
  const kept = runOutput.parse(
    await (await call('GET', `/jobs/${job.id}/runs/${(await newest()).id}/output`)).json()
  );
  expect(kept.cut).toBe(true);
  expect(kept.output).toHaveLength(100_000);
  expect(kept.output.endsWith('xlast')).toBe(true);

  const before = (await newest()).id;
  const big = await fetch(`${url}/3`, { method: 'POST', body: 'y'.repeat(2_000_000) });
  expect(big.status).toBe(200);
  const run = await newest();
  expect(run.id).not.toBe(before);
  expect(run).toMatchObject({ outcome: 'failed', exit_code: 3 });
});

it('keeps the newest 100 outputs of failed runs and of the others', async () => {
  const job = await add();
  await pg.pool.query(
    `WITH r AS (
       INSERT INTO runs (job_id, outcome, finished_at)
       SELECT $1, CASE WHEN n % 2 = 0 THEN 'ok' ELSE 'failed' END, now() - n * interval '1 minute'
         FROM generate_series(1, 240) n RETURNING id, job_id, outcome)
     INSERT INTO run_output (run_id, job_id, failed, output, cut)
     SELECT id, job_id, outcome = 'failed', 'old', false FROM r`,
    [job.id]
  );
  await fetch(`${server.url}${keyOf(job)}/1`, { method: 'POST', body: 'new' });
  const { rows } = await pg.pool.query<{ failed: boolean; n: number; fresh: boolean }>(
    `SELECT failed, count(*)::int AS n, bool_or(output = 'new') AS fresh
       FROM run_output WHERE job_id = $1 GROUP BY 1 ORDER BY 1`,
    [job.id]
  );
  expect(rows).toEqual([
    { failed: false, n: 120, fresh: false },
    { failed: true, n: 100, fresh: true }
  ]);
});

it('tells a status page whether a job is fine, and nothing else', async () => {
  const job = await add();
  expect(job.health_url).toBe(`${CONFIG.publicUrl}/health/${job.id}`);
  const health = async (id: string, method = 'GET') => {
    const res = await fetch(`${server.url}/health/${id}`, { method });
    expect(res.headers.get('cache-control')).toBe('no-store');
    return [res.status, await res.text()];
  };
  expect(await health(job.id)).toEqual([200, '{"status":"new"}']);
  await fetch(`${server.url}${keyOf(job)}/3`);
  expect(await health(job.id)).toEqual([503, '{"status":"failed"}']);
  expect(await health(job.id, 'HEAD')).toEqual([503, '']);
  await fetch(server.url + keyOf(job));
  expect(await health(job.id)).toEqual([200, '{"status":"ok"}']);
  await call('PATCH', `/jobs/${job.id}`, { paused: true });
  expect(await health(job.id)).toEqual([200, '{"status":"paused"}']);
  await call('DELETE', `/jobs/${job.id}`);
  for (const id of [job.id, job.id, 'x', '%00']) expect((await health(id))[0]).toBe(404);
});
