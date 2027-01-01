// SPDX-License-Identifier: AGPL-3.0-or-later

import type pg from 'pg';
import { describe, expect, it } from 'vitest';
import { recordCheckin } from './checkin.ts';
import type { JobRow } from './store.ts';

function fakePool(job: JobRow) {
  const state: JobRow = { ...job };
  let insertedStartedAt: Date | null | undefined;
  const client = {
    async query(sql: string, params?: unknown[]) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK')
        return { rows: [], rowCount: 0 };
      if (sql.includes('FROM jobs WHERE')) return { rows: [{ ...state }], rowCount: 1 };
      if (sql.includes('FROM runs WHERE')) return { rows: [], rowCount: 0 };
      if (sql.includes('INSERT INTO runs')) {
        insertedStartedAt = (params?.[3] as Date | null) ?? null;
        return { rows: [{ id: 1 }], rowCount: 1 };
      }
      if (sql.includes('UPDATE jobs SET')) {
        state.next_due_at = (params?.[1] as Date | null) ?? null;
        state.alerting = Boolean(params?.[2]);
        state.started_at = sql.includes('started_at = NULL')
          ? null
          : ((params?.[3] as Date | null) ?? null);
        return { rows: [], rowCount: 1 };
      }
      throw new Error(`unexpected SQL: ${sql}`);
    },
    release() {}
  };
  const pool = {
    connect: async () => client
  } as unknown as pg.Pool;
  return { pool, state, insertedStartedAt: () => insertedStartedAt };
}

describe('recordCheckin', () => {
  const baseJob = (startedAt: Date | null): JobRow => ({
    id: '00000000-0000-4000-8000-000000000001',
    checkin_key: 'aaaaaaaaaaaaaaaaaaaaaa',
    name: 'Backup',
    schedule: { kind: 'every', seconds: 3600 },
    grace_seconds: 600,
    next_due_at: new Date('2026-12-23T03:00:00Z'),
    started_at: startedAt,
    paused_at: null,
    alerting: false,
    created_at: new Date('2026-12-20T00:00:00Z')
  });

  it('keeps a newer /start timestamp when an earlier check-in finishes later', async () => {
    const newerStart = new Date('2026-12-23T03:00:03Z');
    const db = fakePool(baseJob(newerStart));
    const ok = await recordCheckin(
      db.pool,
      null,
      'aaaaaaaaaaaaaaaaaaaaaa',
      new Date('2026-12-23T03:00:00Z'),
      { bad: false, exitCode: 0 }
    );
    expect(ok).toBe(true);
    expect(db.insertedStartedAt()).toBeNull();
    expect(db.state.started_at).toEqual(newerStart);
  });

  it('clears started_at once consumed by a check-in at or after it', async () => {
    const started = new Date('2026-12-23T02:59:55Z');
    const db = fakePool(baseJob(started));
    await recordCheckin(db.pool, null, 'aaaaaaaaaaaaaaaaaaaaaa', new Date('2026-12-23T03:00:00Z'), {
      bad: false,
      exitCode: 0
    });
    expect(db.insertedStartedAt()).toEqual(started);
    expect(db.state.started_at).toBeNull();
  });
});
