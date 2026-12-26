// SPDX-License-Identifier: AGPL-3.0-or-later

// Applies or reverts db/migrations against $PUNCTUAL_DATABASE_URL before the server starts.
//
//   node scripts/migrate.ts up      apply every pending migration
//   node scripts/migrate.ts down    revert the most recent one

import { connect } from '../src/lib/server/db.ts';
import { migrateDown, migrateUp } from '../src/lib/server/migrate.ts';
import { installQueues } from '../src/lib/server/queues.ts';

const dir = process.env.PUNCTUAL_MIGRATIONS_PATH || 'db/migrations';
const url = process.env.PUNCTUAL_DATABASE_URL;
const cmd = process.argv[2] ?? 'up';

if (!url) {
  process.stderr.write('error: PUNCTUAL_DATABASE_URL is required\n');
  process.exit(1);
}
if (cmd !== 'up' && cmd !== 'down') {
  process.stderr.write('usage: node scripts/migrate.ts up|down\n');
  process.exit(2);
}

// Migrations run without the request pool's statement cap.
const pool = await connect(url, { statementTimeoutMs: 0 });
try {
  if (cmd === 'up') {
    const applied = await migrateUp(pool, dir);
    await installQueues(url);
    process.stdout.write(
      `ok applied=${applied.length ? applied.join(',') : 'none'} queues=installed\n`
    );
  } else {
    const v = await migrateDown(pool, dir);
    process.stdout.write(`ok reverted=${v ?? 'none'}\n`);
  }
} catch (err) {
  process.stderr.write(`error: ${(err as Error).message}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
