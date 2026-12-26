// SPDX-License-Identifier: AGPL-3.0-or-later

// Real-Postgres pool and transaction resilience (postgres-pools standard):
// idle backend drops (57P01), checked-out terminations (25P03), and failed ROLLBACK isolation.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool } from '../../src/lib/server/db.ts';
import { withTransaction } from '../../src/lib/server/tx.ts';
import { spin, type Postgres } from './fixtures/postgres.ts';

let pg: Postgres;

beforeAll(async () => {
  pg = await spin();
});

afterAll(async () => {
  await pg?.pool.end();
});

describe('pg.Pool resilience', () => {
  it('survives idle backend termination (57P01) and recovers on next query', async () => {
    const pool = createPool(pg.url, { max: 1 });
    try {
      const { rows } = await pool.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      const dropped = new Promise<void>((resolve) => pool.once('error', () => resolve()));
      await pg.pool.query('SELECT pg_terminate_backend($1)', [rows[0].pid]);
      await dropped;
      const next = await pool.query<{ n: number }>('SELECT 1 AS n');
      expect(next.rows[0].n).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it('survives checked-out idle_in_transaction_session_timeout (25P03) without crashing', async () => {
    const pool = createPool(pg.url, { max: 1 });
    try {
      const client = await pool.connect();
      let failed = false;
      try {
        const dropped = new Promise<void>((resolve) => client.once('error', () => resolve()));
        await client.query('BEGIN');
        await client.query("SET LOCAL idle_in_transaction_session_timeout = '50ms'");
        await dropped;
        await client.query('SELECT 1');
      } catch {
        failed = true;
      } finally {
        client.release(true);
      }
      expect(failed).toBe(true);
      const next = await pool.query<{ n: number }>('SELECT 1 AS n');
      expect(next.rows[0].n).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it('destroys broken clients after a failed ROLLBACK instead of poisoning a max:1 pool with 25P02', async () => {
    const pool = createPool(pg.url, { max: 1 });
    try {
      await expect(
        withTransaction(pool, async (client) => {
          const { rows } = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
          await pg.pool.query('SELECT pg_terminate_backend($1)', [rows[0].pid]);
          await client.query('SELECT 1');
        })
      ).rejects.toThrow();
      const next = await pool.query<{ n: number }>('SELECT 1 AS n');
      expect(next.rows[0].n).toBe(1);
    } finally {
      await pool.end();
    }
  });
});
