// SPDX-License-Identifier: AGPL-3.0-or-later

// Background work on pg-boss, in the schema `pgboss` of the app's own database.
// The migrate step installs it (installQueues), never the server's start.
//
//   deadline-pass  every minute: closes slots whose deadline has passed.
//   alert-send     one alert, sent in the transaction that records its run.
//                  Retried for about an hour, then kept in alert-send-dead.
//   prune          daily: runs older than 400 days, delivered alert ids, old sessions.

import type pg from 'pg';
import { PgBoss } from 'pg-boss';
import { log } from './log.ts';
import { TrustedError } from './safe-err.ts';

export const DEADLINE_PASS = 'deadline-pass';
export const ALERT_SEND = 'alert-send';
export const PRUNE = 'prune';

const dead = (name: string) => `${name}-dead`;
const DEAD_OPTIONS = { retentionSeconds: 1_209_600 };

const QUEUES = [
  ...[DEADLINE_PASS, ALERT_SEND, PRUNE].map((name) => ({
    name: dead(name),
    options: DEAD_OPTIONS
  })),
  {
    name: DEADLINE_PASS,
    options: {
      // One pass at a time; a slow one swallows the next minute's tick.
      policy: 'exclusive' as const,
      retryLimit: 1,
      retryDelay: 5,
      expireInSeconds: 120,
      deadLetter: dead(DEADLINE_PASS)
    }
  },
  {
    name: ALERT_SEND,
    options: {
      policy: 'standard' as const,
      retryLimit: 10,
      retryDelay: 15,
      retryBackoff: true,
      retryDelayMax: 600,
      expireInSeconds: 60,
      deadLetter: dead(ALERT_SEND)
    }
  },
  {
    name: PRUNE,
    options: {
      policy: 'exclusive' as const,
      retryLimit: 3,
      retryDelay: 300,
      expireInSeconds: 600,
      deadLetter: dead(PRUNE)
    }
  }
];

/** A PgBoss that sends jobs; with `worker` it also schedules and maintains. */
export function newBoss(url: string, worker: boolean): PgBoss {
  const boss = new PgBoss({
    connectionString: url,
    schema: 'pgboss',
    application_name: 'punctual-jobs',
    max: 3,
    migrate: false,
    createSchema: false,
    supervise: worker,
    schedule: worker
  });
  boss.on('error', (err) => log.error({ err }, 'jobs_error'));
  return boss;
}

/** Creates or upgrades the pg-boss schema and the queues. Run by scripts/migrate.ts. */
export async function installQueues(url: string): Promise<void> {
  const boss = new PgBoss({
    connectionString: url,
    schema: 'pgboss',
    application_name: 'punctual-migrate',
    max: 1,
    migrate: true,
    createSchema: true,
    supervise: false,
    schedule: false
  });
  boss.on('error', (err) => log.error({ err }, 'jobs_install_error'));
  try {
    await boss.start();
    for (const q of QUEUES) {
      const { policy = 'standard', ...options } = { policy: undefined, ...q.options };
      const existing = await boss.getQueue(q.name);
      if (!existing) {
        await boss.createQueue(q.name, { policy, ...options });
        continue;
      }
      // pg-boss cannot change a queue's policy in place; a new policy needs a new name.
      if (existing.policy !== policy) throw new TrustedError('jobs_queue_policy_changed');
      await boss.updateQueue(q.name, options);
    }
  } finally {
    await boss.stop({ graceful: false }).catch((stopErr) => {
      log.warn({ err: stopErr }, 'jobs_install_stop_failed');
    });
  }
}

/** Sends a job in the caller's transaction: both are written, or neither. */
export async function sendInTx(
  boss: PgBoss,
  client: pg.PoolClient,
  queue: string,
  data: object
): Promise<void> {
  const id = await boss.send(queue, data, {
    db: { executeSql: (text, values) => client.query(text, values as unknown[]) }
  });
  if (!id) throw new TrustedError('job_not_sent');
}
