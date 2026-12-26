// SPDX-License-Identifier: AGPL-3.0-or-later

// Process-wide runtime state, set up once by the `init` server hook.
// Nothing here runs at import time, so `vite build` never touches a database.

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Alerts, QueueAlert } from './alerts.ts';
import { channelsOf } from './channels.ts';
import { loadConfig, type Config } from './config.ts';
import { connect } from './db.ts';
import { log, setLogLevel } from './log.ts';
import { ALERT_SEND, newBoss, sendInTx } from './queues.ts';
import { createSignIn, type SignIn } from './sign-in.ts';
import { startWorker } from './worker.ts';

export interface Runtime {
  config: Config;
  pool: pg.Pool;
  revision: string;
  /** Null while no alert channel is set. */
  alerts: Alerts | null;
  queueAlert: QueueAlert;
  /** Browser sign-in; null when it is not configured. */
  signIn: SignIn | null;
}

/**
 * server.js runs this on SIGTERM before it exits. It lives on globalThis
 * because server.js and the adapter build load separate copies of this module.
 */
export const SHUTDOWN_HOOK = Symbol.for('punctual.shutdown');

let runtime: Runtime | null = null;

/** The runtime; throws if the init hook has not completed. */
export function rt(): Runtime {
  if (!runtime) throw new Error('server runtime not initialised');
  return runtime;
}

/** REVISION env (set at image build), else `git rev-parse HEAD`, else "unknown". */
function resolveRevision(env: Record<string, string | undefined>): string {
  if (env.REVISION) return env.REVISION;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return 'unknown';
  }
}

export async function initApp(env: Record<string, string | undefined>): Promise<Runtime> {
  if (runtime) return runtime;
  const config = loadConfig(env);
  setLogLevel(config.logLevel);
  const pool = await connect(config.databaseUrl);
  const alerts = config.alerts && {
    publicUrl: config.alerts.publicUrl,
    channels: channelsOf(config.alerts)
  };
  // The queue takes its settings from the installed schema, so it starts only when needed.
  const boss = config.worker || alerts ? newBoss(config.databaseUrl, config.worker) : null;
  try {
    await boss?.start();
    const queueAlert: QueueAlert =
      boss && alerts
        ? async (client, alert) => {
            for (const { name } of alerts.channels) {
              // Its own id, so that a delivery to one channel does not count for another.
              await sendInTx(boss, client, ALERT_SEND, {
                ...alert,
                id: randomUUID(),
                channel: name
              });
            }
          }
        : null;
    if (boss && config.worker) {
      await startWorker(boss, {
        pool,
        queue: queueAlert,
        alerts,
        zone: config.timeZone
      });
    }
    if (!alerts) log.warn('alerts_not_configured');
    const signIn = config.signIn ? createSignIn(pool, config.signIn) : null;
    runtime = { config, pool, revision: resolveRevision(env), alerts, queueAlert, signIn };
    (globalThis as Record<symbol, unknown>)[SHUTDOWN_HOOK] = async () => {
      try {
        await boss?.stop({ graceful: true, timeout: 15_000 });
      } finally {
        await pool.end();
      }
    };
    return runtime;
  } catch (err) {
    await boss?.stop({ graceful: false }).catch((stopErr) => {
      log.warn({ err: stopErr }, 'init_cleanup_boss_failed');
    });
    await pool.end().catch((endErr) => {
      log.warn({ err: endErr }, 'init_cleanup_pool_failed');
    });
    throw err;
  }
}
