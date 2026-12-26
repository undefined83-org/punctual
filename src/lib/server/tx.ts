// SPDX-License-Identifier: AGPL-3.0-or-later

// One transaction helper for every module.
import type pg from 'pg';
import { log } from './log.ts';

/**
 * Runs fn inside BEGIN/COMMIT on one pooled connection. On failure it rolls back and rethrows
 * the original error. A connection whose ROLLBACK failed is released with that error, so pg
 * destroys it instead of returning an aborted transaction (25P02) or a dead socket to the pool.
 */
export async function withTransaction<T>(
  pool: pg.Pool,
  fn: (c: pg.PoolClient) => Promise<T>,
  begin = 'BEGIN'
): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query(begin);
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      log.warn({ err: rollbackErr }, 'tx_rollback_failed');
      broken = rollbackErr instanceof Error ? rollbackErr : new Error('rollback_failed');
    }
    throw err;
  } finally {
    client.release(broken);
  }
}
