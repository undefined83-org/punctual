// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, expect, it, vi } from 'vitest';
import { log, setLogLevel } from './log.ts';
import { errorResponse, internal } from './httperr.ts';

afterEach(() => {
  setLogLevel(undefined);
  vi.restoreAllMocks();
});

function capture() {
  const lines: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation(
    (chunk) => (lines.push(String(chunk)), true)
  );
  return lines;
}

it("watchdog#16: the logger writes level, time, service, the error's code and redacts secrets", () => {
  const lines = capture();
  const err = Object.assign(new Error('connect SECRET-CANARY'), { code: 'ECONNREFUSED' });
  log.error(
    {
      err,
      token: 'SECRET-CANARY',
      request: { password: 'SECRET-CANARY', secret: 'SECRET-CANARY' }
    },
    'probe_failed'
  );
  expect(JSON.parse(lines[0])).toMatchObject({
    level: 'error',
    msg: 'probe_failed',
    service: 'punctual',
    token: '[redacted]',
    request: { password: '[redacted]', secret: '[redacted]' },
    err: { category: 'system', code: 'ECONNREFUSED' }
  });
  expect(Date.parse(JSON.parse(lines[0]).time)).not.toBeNaN();
  expect(lines.join('')).not.toContain('SECRET-CANARY');
});

it('watchdog#16: a 500 logs request_failed with the inner error through safeErr, never its message', async () => {
  const lines = capture();
  const res = errorResponse(
    Object.assign(new Error('relation SECRET-CANARY'), { code: '42P01' }),
    'req-1'
  );
  expect(res.status).toBe(500);
  expect(lines.map((l) => JSON.parse(l))).toMatchObject([
    {
      level: 'error',
      msg: 'request_failed',
      code: 'internal',
      status: 500,
      request_id: 'req-1',
      err: { category: 'database', code: '42P01' }
    }
  ]);
  errorResponse(internal('SECRET-CANARY as a string'), 'req-2');
  expect(JSON.parse(lines[1]).err).toEqual({ category: 'thrown_value' });
  expect(lines.join('')).not.toContain('SECRET-CANARY');
});

it('watchdog#16: PUNCTUAL_LOG_LEVEL filters, and an unknown value means info', () => {
  const lines = capture();
  setLogLevel('warn');
  log.info('hidden');
  setLogLevel('loud');
  log.info('shown');
  expect(lines.map((l) => JSON.parse(l).msg)).toEqual(['shown']);
});

it('watchdog#16: a configuration error keeps its message, which names the variable and never its value', async () => {
  const { loadConfig } = await import('./config.ts');
  const lines = capture();
  let err: unknown;
  try {
    loadConfig({
      // Built at runtime so secret detection does not read the canary as a credential.
      PUNCTUAL_DATABASE_URL: ['postgres://u', 'SECRET-CANARY@h/db'].join(':'),
      PUNCTUAL_SESSION_KEY: 'c2hvcnQ='
    });
  } catch (e) {
    err = e;
  }
  log.fatal({ err }, 'init_failed');
  expect(JSON.parse(lines[0]).err).toMatchObject({
    category: 'trusted',
    type: 'ConfigError',
    message: expect.stringContaining('PUNCTUAL_SESSION_KEY: at least 32 bytes once decoded')
  });
  expect(lines.join('')).not.toContain('SECRET-CANARY');
});

it('watchdog#16: an unknown PUNCTUAL_LOG_LEVEL, even an inherited name like toString, falls back to info', () => {
  for (const wanted of ['toString', 'constructor', 'typo']) {
    setLogLevel(wanted);
    expect(log.level).toBe('info');
  }
});

it('watchdog#16: an incoming X-Request-Id is kept only in a request-id shape, so header text never reaches a log', async () => {
  const { requestIdFor } = await import('./requestid.ts');
  const id = (v: string) => requestIdFor(new Headers({ 'x-request-id': v }));
  expect(id('3f2b8c1e-9a4d-4c2b-8f1e-2a9b7c6d5e4f')).toBe('3f2b8c1e-9a4d-4c2b-8f1e-2a9b7c6d5e4f');
  expect(id('0123456789abcdef0123456789abcdef')).toBe('0123456789abcdef0123456789abcdef');
  expect(id('Bearer SECRET-CANARY')).not.toContain('SECRET-CANARY');
  expect(id(requestIdFor(new Headers()))).toMatch(/-\d{6}$/);
});
