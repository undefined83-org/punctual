// SPDX-License-Identifier: AGPL-3.0-or-later

import { spawn } from 'node:child_process';
import { expect, it } from 'vitest';
import { migrateDown, migrateUp } from '../../src/lib/server/migrate.ts';
import { MIGRATIONS_DIR, spin } from './fixtures/postgres.ts';
import { startServer } from './fixtures/server.ts';

function runMigrate(
  url: string,
  arg = 'up'
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/migrate.ts', arg], {
      env: { ...process.env, PUNCTUAL_DATABASE_URL: url, PUNCTUAL_MIGRATIONS_PATH: MIGRATIONS_DIR }
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += String(d)));
    child.stderr.on('data', (d) => (stderr += String(d)));
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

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

it('never prints a database URL password on connection or URL failure', async () => {
  const secret = ['pw', 'never', 'leak', '99'].join('-');
  for (const host of ['bad host/punctual_test', 'host:notaport/punctual_test']) {
    const badUrl = [['postgres://u', secret].join(':'), host].join('@');
    const res = await runMigrate(badUrl);
    expect(res.status).toBe(1);
    expect(res.stdout).not.toContain('ok ');
    expect(res.stdout + res.stderr).not.toContain(secret);
    expect(res.stderr).toMatch(/^error: \{/);
  }
});

it('serializes two concurrent migrate runs on a clean database', async () => {
  const { url, pool } = await spin({ migrate: false });
  try {
    const [a, b] = await Promise.all([runMigrate(url), runMigrate(url)]);
    expect([a.status, b.status], `a=${a.stderr} b=${b.stderr}`).toEqual([0, 0]);
    const outputs = [a.stdout, b.stdout].sort();
    expect(outputs[0]).toMatch(/^ok applied=1,/);
    expect(outputs[1]).toBe('ok applied=none queues=installed\n');
  } finally {
    await pool.end();
  }
});

it('exits 1 without leaking credentials when installQueues fails after migrations', async () => {
  const { url, pool } = await spin({ migrate: false });
  try {
    // Break pgboss schema setup so migrateUp succeeds and installQueues fails inside boss.start().
    await pool.query('CREATE SCHEMA pgboss; CREATE TABLE pgboss.version (bad int)');
    const parsed = new URL(url);
    const secret = ['queue', 'fail', 'tok'].join('-');
    const urlWithPass = [
      [`${parsed.protocol}//${parsed.username || 'postgres'}`, secret].join(':'),
      `${parsed.host}${parsed.pathname}`
    ].join('@');
    const res = await runMigrate(urlWithPass);
    expect(res.status).toBe(1);
    expect(res.stdout).not.toContain('ok ');
    expect(res.stdout + res.stderr).not.toContain(secret);
    expect(res.stderr).toMatch(/^error: \{/);
  } finally {
    await pool.end();
  }
});
