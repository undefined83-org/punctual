// SPDX-License-Identifier: AGPL-3.0-or-later

// The Postgres pool. Queries live next to the rules that use them (store.ts, read.ts).

import pg from 'pg';
import { log } from './log.ts';

// int8 ids and counts fit a JS number here; runs.id stays a string on the wire.
pg.types.setTypeParser(20, (v: string) => Number(v));

/**
 * statementTimeoutMs caps each statement server-side (default 15 s); 0 turns it off for
 * the migrate step.
 */
export function createPool(
  url: string,
  opts: { statementTimeoutMs?: number; max?: number } = {}
): pg.Pool {
  const statementTimeout = opts.statementTimeoutMs ?? 15_000;
  const pool = new pg.Pool({
    connectionString: url,
    max: opts.max ?? 10,
    idleTimeoutMillis: 30_000,
    maxLifetimeSeconds: 30 * 60,
    connectionTimeoutMillis: 5_000,
    statement_timeout: statementTimeout > 0 ? statementTimeout : undefined,
    // A transaction left open releases its locks after 30 s.
    idle_in_transaction_session_timeout: 30_000,
    options: '-c TimeZone=UTC',
    application_name: 'punctual'
  });
  // An idle connection dropped by a restart or failover is reported, not fatal.
  pool.on('error', (err) => log.error({ err }, 'db_pool_error'));
  pool.on('connect', (client) =>
    client.on('error', (err) => log.error({ err }, 'db_client_error'))
  );
  return pool;
}

/** Opens a pool and pings it. */
export async function connect(
  url: string,
  opts: { statementTimeoutMs?: number; max?: number } = {}
): Promise<pg.Pool> {
  const pool = createPool(url, opts);
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    await pool.end();
    throw err;
  }
  return pool;
}
