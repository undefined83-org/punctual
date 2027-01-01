// SPDX-License-Identifier: AGPL-3.0-or-later

// Forward-only migration runner over db/migrations/NNNNNN_name.up.sql.
// A schema_migrations table records applied versions; each migration and
// its bookkeeping row commit in one transaction unless the file begins
// with `-- no-transaction` (for CREATE/DROP INDEX CONCURRENTLY). The deploy
// step invokes scripts/migrate.ts before starting the server.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type pg from 'pg';
import { log } from './log.ts';
import { TrustedError } from './safe-err.ts';
import { withTransaction } from './tx.ts';

const NO_TX_LOCK_TIMEOUT = '5s';
const MIGRATION_LOCK_KEY = 'punctual_migrations';
const CREATE_CONCURRENTLY_RE =
  /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\b/i;

/** True when a migration file opts out of the per-file transaction wrapper. */
export function isNoTransaction(sql: string): boolean {
  return /^-- no-transaction\b/.test(sql);
}

/** Splits a `-- no-transaction` SQL file into individual statements, dropping line comments. */
export function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*$/m)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
}

/**
 * Runs a `-- no-transaction` file one statement at a time outside a transaction
 * block so CREATE/DROP INDEX CONCURRENTLY succeeds without hitting a short
 * statement timeout. Any INVALID index left by a previous failed concurrent
 * build is dropped before rebuilding.
 */
async function runOutsideTransaction(
  pool: pg.Pool,
  sql: string,
  file: string,
  finish: (c: pg.PoolClient) => Promise<void>
): Promise<void> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query(`SET lock_timeout = '${NO_TX_LOCK_TIMEOUT}'`);
    await client.query('SET statement_timeout = 0');
    for (const stmt of splitStatements(sql)) {
      const built = CREATE_CONCURRENTLY_RE.exec(stmt);
      if (built) {
        const indexName = built[1];
        const { rows } = await client.query(
          `SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
           WHERE c.relname = $1 AND c.relnamespace = current_schema()::regnamespace
             AND NOT i.indisvalid`,
          [indexName]
        );
        if (rows.length > 0) {
          await client.query(`DROP INDEX CONCURRENTLY IF EXISTS "${indexName}"`);
        }
      }
      try {
        await client.query(stmt);
      } catch (err) {
        throw new TrustedError(`apply_migration_failed:${file}`, { cause: err });
      }
    }
    await finish(client);
  } finally {
    try {
      await client.query('RESET lock_timeout');
      await client.query('RESET statement_timeout');
    } catch (resetErr) {
      log.warn({ err: resetErr }, 'migrate_reset_timeouts_failed');
      broken = resetErr instanceof Error ? resetErr : new Error('reset_timeouts_failed');
    }
    client.release(broken);
  }
}

interface Migration {
  version: number;
  name: string;
  file: string;
}

async function listMigrations(dir: string, suffix: '.up.sql' | '.down.sql'): Promise<Migration[]> {
  const out: Migration[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(suffix)) continue;
    // "000001_workspaces.up.sql" → version=1, name="workspaces"
    const base = entry.name.slice(0, -suffix.length);
    const idx = base.indexOf('_');
    if (idx <= 0) throw new Error(`bad migration name "${entry.name}"`);
    const version = Number(base.slice(0, idx));
    if (!Number.isInteger(version)) throw new Error(`bad migration version in "${entry.name}"`);
    out.push({ version, name: base.slice(idx + 1), file: entry.name });
  }
  return out.sort((a, b) => a.version - b.version);
}

/** Checks that the ledger contains the latest bundled migration without modifying the database. */
export async function schemaAtHead(pool: pg.Pool, dir: string): Promise<boolean> {
  const head = (await listMigrations(dir, '.up.sql')).at(-1);
  if (!head) return false;
  try {
    const { rows } = await pool.query<{ applied: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = $1) AS applied',
      [head.version]
    );
    return rows[0].applied;
  } catch (err) {
    // PostgreSQL undefined_table: the migration ledger has yet to be created.
    if ((err as pg.DatabaseError).code === '42P01') return false;
    throw err;
  }
}

async function ensureTable(pool: pg.Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
        version BIGINT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
}

const inTx = withTransaction;

/** Serializes concurrent migration runs across processes with a session advisory lock. */
export async function withMigrationLock<T>(pool: pg.Pool, work: () => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let locked = false;
  let broken: Error | undefined;
  try {
    await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [MIGRATION_LOCK_KEY]);
    locked = true;
    return await work();
  } finally {
    if (locked) {
      try {
        await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [
          MIGRATION_LOCK_KEY
        ]);
      } catch (unlockErr) {
        log.warn({ err: unlockErr }, 'migrate_unlock_failed');
        broken = unlockErr instanceof Error ? unlockErr : new Error('migrate_unlock_failed');
      }
    }
    client.release(broken);
  }
}

/** Applies every pending .up.sql in version order. Returns the versions applied. */
export async function migrateUp(
  pool: pg.Pool,
  dir: string,
  opts: { locked?: boolean } = {}
): Promise<number[]> {
  if (!opts.locked) return withMigrationLock(pool, () => migrateUp(pool, dir, { locked: true }));
  await ensureTable(pool);
  const applied: number[] = [];
  for (const m of await listMigrations(dir, '.up.sql')) {
    const { rows } = await pool.query(
      'SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = $1) AS e',
      [m.version]
    );
    if (rows[0].e) continue;
    const body = await readFile(join(dir, m.file), 'utf8');
    if (isNoTransaction(body)) {
      await runOutsideTransaction(pool, body, m.file, async (c) => {
        await c.query('INSERT INTO schema_migrations (version) VALUES ($1)', [m.version]);
      });
    } else {
      await inTx(pool, async (c) => {
        try {
          await c.query(body);
        } catch (err) {
          throw new TrustedError(`apply_migration_failed:${m.file}`, { cause: err });
        }
        await c.query('INSERT INTO schema_migrations (version) VALUES ($1)', [m.version]);
      });
    }
    applied.push(m.version);
  }
  return applied;
}

/** Reverts the most recently applied migration. Returns its version, or null if none. */
export async function migrateDown(
  pool: pg.Pool,
  dir: string,
  opts: { locked?: boolean } = {}
): Promise<number | null> {
  if (!opts.locked) return withMigrationLock(pool, () => migrateDown(pool, dir, { locked: true }));
  await ensureTable(pool);
  const { rows } = await pool.query('SELECT max(version) AS v FROM schema_migrations');
  if (rows[0].v === null) return null;
  const version = Number(rows[0].v);
  const m = (await listMigrations(dir, '.down.sql')).find((x) => x.version === version);
  if (!m) throw new TrustedError(`no_down_migration:${version}`);
  const body = await readFile(join(dir, m.file), 'utf8');
  if (isNoTransaction(body)) {
    await runOutsideTransaction(pool, body, m.file, async (c) => {
      await c.query('DELETE FROM schema_migrations WHERE version = $1', [version]);
    });
  } else {
    await inTx(pool, async (c) => {
      try {
        await c.query(body);
      } catch (err) {
        throw new TrustedError(`revert_migration_failed:${m.file}`, { cause: err });
      }
      await c.query('DELETE FROM schema_migrations WHERE version = $1', [version]);
    });
  }
  return version;
}
