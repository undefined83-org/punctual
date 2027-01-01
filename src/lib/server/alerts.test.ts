// SPDX-License-Identifier: AGPL-3.0-or-later

import type pg from 'pg';
import { expect, it } from 'vitest';
import { deliver, messageOf, type Alert, type AlertChannel } from './alerts.ts';

const about = {
  id: '3f0e8f6e-5f0a-4c39-9a57-0f4a51d6a001',
  jobId: '3f0e8f6e-5f0a-4c39-9a57-0f4a51d6a002',
  name: 'Photo backup',
  zone: 'Asia/Jerusalem'
};

it('names the job, the time in its own zone and the page to open', () => {
  const missed: Alert = {
    ...about,
    kind: 'missed',
    dueAt: '2026-12-23T01:30:00.000Z',
    graceSeconds: 1800
  };
  expect(messageOf(missed, 'UTC', 'https://p.example')).toEqual({
    id: about.id,
    kind: 'missed',
    title: 'Photo backup did not run',
    message: 'Expected Wed 23 Dec, 03:30 GMT+2. No check-in within 30 minutes.',
    link: `https://p.example/?job=${about.jobId}`
  });
});

it('uses the configured zone for a job without one', () => {
  const failed: Alert = {
    ...about,
    zone: null,
    kind: 'failed',
    at: '2026-12-23T01:30:00.000Z',
    exitCode: 2
  };
  expect(messageOf(failed, 'UTC', 'https://p.example')).toMatchObject({
    message: 'It ended with exit code 2 on Wed 23 Dec, 01:30 UTC.'
  });
});

it('counts the jobs an outage touched', () => {
  const away = {
    id: about.id,
    kind: 'outage',
    from: '2026-12-23T01:00:00.000Z',
    to: '2026-12-23T02:00:00.000Z'
  };
  const text = (jobs: number) =>
    messageOf({ ...away, jobs } as Alert, 'UTC', 'https://p.example').message;
  expect(text(1)).toContain('1 job could');
  expect(text(3)).toContain('3 jobs could');
});

it('does not rethrow when INSERT into alerts_sent fails after a successful send', async () => {
  let sends = 0;
  let inserts = 0;
  const channel: AlertChannel = {
    name: 'ntfy',
    async send() {
      sends++;
    }
  };
  const query = async (sql: string) => {
    if (sql.includes('INSERT INTO alerts_sent')) {
      inserts++;
      throw new Error('db connection dropped');
    }
    return { rows: [], rowCount: 0 };
  };
  const client = { query, release() {} };
  const pool = { query, connect: async () => client } as unknown as pg.Pool;
  const msg = messageOf({ id: about.id, kind: 'test' }, 'UTC', 'https://p.example');
  await expect(deliver(pool, channel, msg)).resolves.toBe('sent');
  expect(sends).toBe(1);
  expect(inserts).toBeGreaterThanOrEqual(1);
});
