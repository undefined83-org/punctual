// SPDX-License-Identifier: AGPL-3.0-or-later

// static/punctual.sh, the wrapper people download, run by a real shell against a local server.

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { afterEach, beforeEach, expect, it } from 'vitest';

let server: Server;
let base: string;
let temp: string;
let calls: { path: string; body: string }[];

beforeEach(async () => {
  calls = [];
  server = createServer(async (req, res) => {
    calls.push({ path: req.url ?? '', body: await text(req) });
    res.end('ok');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  temp = mkdtempSync(join(tmpdir(), 'punctual-sh-'));
});

afterEach(() => {
  server.close();
  rmSync(temp, { recursive: true });
});

function start(args: string[], env: Record<string, string> = {}) {
  const child = spawn('sh', ['static/punctual.sh', ...args], {
    env: { PATH: process.env.PATH, TMPDIR: temp, PUNCTUAL_URL: `${base}/`, ...env }
  });
  const done = Promise.all([text(child.stdout), text(child.stderr), once(child, 'close')]).then(
    ([out, err, [code]]) => ({ out, err, code: code as number })
  );
  return { child, done };
}
const run = (script: string, env?: Record<string, string>) =>
  start(['run', 'key', '--', 'sh', '-c', script], env).done;

it('reports the start, the exit code and both streams, and leaves them as they are', async () => {
  const r = await run('echo to out; echo to err >&2; exit 7');
  expect(r).toEqual({ out: 'to out\n', err: 'to err\n', code: 7 });
  expect(calls.map((c) => c.path)).toEqual(['/in/key/start', '/in/key/7']);
  expect(calls[1].body).toContain('to out\n');
  expect(calls[1].body).toContain('to err\n');
  expect(readdirSync(temp)).toEqual([]);
});

it('takes a whole address, arguments with spaces, and standard input', async () => {
  const { child, done } = start(
    ['run', `${base}/in/other`, '--', 'sh', '-c', 'cat; echo "$1"', 'x', 'a  b'],
    {
      PUNCTUAL_URL: ''
    }
  );
  child.stdin.end('typed\n');
  expect(await done).toEqual({ out: 'typed\na  b\n', err: '', code: 0 });
  expect(calls.map((c) => c.path)).toEqual(['/in/other/start', '/in/other/0']);
});

it('sends the end of a long output', async () => {
  const r = await run('head -c 300000 /dev/zero | tr "\\0" x; echo; echo the end');
  expect(r.out.length).toBe(300_009);
  expect(calls[1].body.length).toBe(100_000);
  expect(calls[1].body.endsWith('the end\n')).toBe(true);
});

it('keeps the exit code when Punctual cannot be reached', async () => {
  const r = await run('echo done; exit 3', { PUNCTUAL_URL: 'http://127.0.0.1:1' });
  expect(r.code).toBe(3);
  expect(r.out).toBe('done\n');
  expect(r.err).toContain('punctual: the check-in did not arrive');
});

it('passes a stop signal on, and reports how the job ended', async () => {
  const { child, done } = start([
    ...['run', 'key', '--', 'sh', '-c'],
    'trap "echo stopping; exit 9" TERM; echo ready; while :; do sleep 0.1; done'
  ]);
  await once(child.stdout, 'readable');
  child.kill('SIGTERM');
  expect((await done).code).toBe(9);
  expect(calls[1]).toEqual({ path: '/in/key/9', body: 'ready\nstopping\n' });
});

it('does not wait for what the job left running', async () => {
  const { child, done } = start(['run', 'key', '--', 'sh', '-c', 'sleep 30 & echo $!']);
  const [code] = (await once(child, 'exit')) as [number];
  expect(code).toBe(0);
  const left = Number(calls[1].body);
  expect(left).toBeGreaterThan(1);
  process.kill(left);
  await done;
});

it('explains itself when it is called wrongly', async () => {
  const { done } = start(['run', 'key', 'backup']);
  const r = await done;
  expect(r.code).toBe(64);
  expect(r.err).toContain('usage: punctual run');
  expect(calls).toEqual([]);
});
