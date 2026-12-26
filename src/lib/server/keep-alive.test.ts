// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// server.js runs as its own process, so the setting is checked in its source (#12).
describe('server.js timeouts', () => {
  const source = readFileSync('server.js', 'utf8');

  it('outlives the gateway idle pool of 60 s', () => {
    const match = /server\.keepAliveTimeout = ([\d_]+);/.exec(source);
    expect(Number(match?.[1].replaceAll('_', ''))).toBeGreaterThanOrEqual(120_000);
  });

  it('caps total request duration to limit slow-body connections', () => {
    const match = /server\.requestTimeout = ([\d_]+);/.exec(source);
    const ms = Number(match?.[1].replaceAll('_', ''));
    expect(ms).toBeGreaterThanOrEqual(15_000);
    expect(ms).toBeLessThanOrEqual(60_000);
  });

  it('drains in-flight HTTP requests before stopping background jobs and Postgres', () => {
    const reqIdx = source.indexOf('await requests;');
    const jobsIdx = source.indexOf('await stopJobs();');
    expect(reqIdx).toBeGreaterThan(-1);
    expect(jobsIdx).toBeGreaterThan(reqIdx);
  });
});
