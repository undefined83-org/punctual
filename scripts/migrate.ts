// SPDX-License-Identifier: AGPL-3.0-or-later

// Applies or reverts db/migrations against $PUNCTUAL_DATABASE_URL before the server starts.
//
//   node scripts/migrate.ts up      apply every pending migration
//   node scripts/migrate.ts down    revert the most recent one

import type pg from 'pg';
import { readMigrateEnv } from '../src/lib/server/config.ts';
import { connect } from '../src/lib/server/db.ts';
import { migrateDown, migrateUp, withMigrationLock } from '../src/lib/server/migrate.ts';
import { installQueues } from '../src/lib/server/queues.ts';
import { safeErr } from '../src/lib/server/safe-err.ts';

const { dir, url } = readMigrateEnv();
const cmd = process.argv[2] ?? 'up';

if (!url) {
  process.stderr.write('error: PUNCTUAL_DATABASE_URL is required\n');
  process.exit(1);
}
if (cmd !== 'up' && cmd !== 'down') {
  process.stderr.write('usage: node scripts/migrate.ts up|down\n');
  process.exit(2);
}

// Migrations run without the request pool's statement cap, serialized by an advisory lock.
let pool: pg.Pool | undefined;
try {
  pool = await connect(url, { statementTimeoutMs: 0 });
  const activePool = pool;
  await withMigrationLock(activePool, async () => {
    if (cmd === 'up') {
      const applied = await migrateUp(activePool, dir, { locked: true });
      await installQueues(url);
      process.stdout.write(
        `ok applied=${applied.length ? applied.join(',') : 'none'} queues=installed\n`
      );
    } else {
      const v = await migrateDown(activePool, dir, { locked: true });
      process.stdout.write(`ok reverted=${v ?? 'none'}\n`);
    }
  });
} catch (err) {
  // Never print raw error messages: they may contain database URLs or credentials.
  process.stderr.write(`error: ${JSON.stringify(safeErr(err))}\n`);
  process.exitCode = 1;
} finally {
  if (pool) {
    await pool.end().catch((endErr) => {
      process.stderr.write(`error: ${JSON.stringify(safeErr(endErr))}\n`);
      process.exitCode = 1;
    });
  }
}
