// SPDX-License-Identifier: AGPL-3.0-or-later

// A clean, migrated Postgres. Each spin() wipes the test database and installs the
// migrations and the queues again. Its name must end in "_test".

import type pg from 'pg';
import { connect } from '../../../src/lib/server/db.ts';
import { migrateUp } from '../../../src/lib/server/migrate.ts';
import { installQueues } from '../../../src/lib/server/queues.ts';

const URL_ = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:55502/punctual_test';
export const MIGRATIONS_DIR = new URL('../../../db/migrations', import.meta.url).pathname;

export interface Postgres {
  url: string;
  pool: pg.Pool;
}

export async function spin({ migrate = true } = {}): Promise<Postgres> {
  const name = new URL(URL_).pathname.slice(1);
  if (!name.endsWith('_test')) throw new Error(`refusing to reset database "${name}"`);
  const pool = await connect(URL_);
  await pool.query(
    'DROP SCHEMA IF EXISTS pgboss CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public'
  );
  if (migrate) {
    await migrateUp(pool, MIGRATIONS_DIR);
    await installQueues(URL_);
  }
  return { url: URL_, pool };
}
