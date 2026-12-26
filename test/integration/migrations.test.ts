// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';
import { migrateDown, migrateUp } from '../../src/lib/server/migrate.ts';
import { MIGRATIONS_DIR, spin } from './fixtures/postgres.ts';
import { startServer } from './fixtures/server.ts';

it('is ready only at the newest migration, and the migrations go down and up again', async () => {
  const { url, pool } = await spin({ migrate: false });
  const server = await startServer(url);
  const ready = async () => (await fetch(server.url + '/readyz')).status;
  const tables = async () =>
    (
      await pool.query<{ t: string }>(
        `SELECT tablename AS t FROM pg_tables
          WHERE schemaname = 'public' AND tablename <> 'schema_migrations' ORDER BY 1`
      )
    ).rows.map((r) => r.t);
  try {
    // The server itself never migrates.
    expect(await tables()).toEqual([]);
    expect(await ready()).toBe(503);
    await migrateUp(pool, MIGRATIONS_DIR);
    const all = await tables();
    expect(all).toContain('jobs');
    expect(await ready()).toBe(200);
    for (let v = await migrateDown(pool, MIGRATIONS_DIR); v; ) {
      v = await migrateDown(pool, MIGRATIONS_DIR);
    }
    expect(await tables()).toEqual([]);
    expect(await ready()).toBe(503);
    expect((await fetch(server.url + '/healthz')).status).toBe(200);
    await migrateUp(pool, MIGRATIONS_DIR);
    expect(await tables()).toEqual(all);
  } finally {
    await server.stop();
    await pool.end();
  }
});
