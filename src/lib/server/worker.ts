// SPDX-License-Identifier: AGPL-3.0-or-later

// The queues' handlers (queues.ts names them) and their schedules.

import type pg from 'pg';
import type { JobWithMetadata, PgBoss } from 'pg-boss';
import {
  alertSchema,
  deliver,
  messageOf,
  queuedFor,
  type Alerts,
  type QueueAlert
} from './alerts.ts';
import { deadlinePass, prune } from './deadlines.ts';
import { log } from './log.ts';
import { ALERT_SEND, DEADLINE_PASS, PRUNE } from './queues.ts';

export interface WorkerDeps {
  pool: pg.Pool;
  queue: QueueAlert;
  /** Null while no channel is set. */
  alerts: Alerts | null;
  zone: string;
}

export async function startWorker(boss: PgBoss, d: WorkerDeps): Promise<void> {
  const work = (queue: string, handle: (job: JobWithMetadata<object>) => Promise<unknown>) =>
    boss.work<object, unknown, { includeMetadata: true }>(
      queue,
      { includeMetadata: true },
      async ([job]) => {
        try {
          return await handle(job);
        } catch (err) {
          // The last attempt goes to the dead-letter queue: someone may need to look.
          const level = job.retryCount >= job.retryLimit ? 'error' : 'warn';
          log[level]({ err, queue, job_id: job.id, attempt: job.retryCount }, 'job_failed');
          throw err;
        }
      }
    );

  await work(DEADLINE_PASS, () => deadlinePass(d.pool, d.queue, new Date()));
  await work(PRUNE, () => prune(d.pool, new Date()));
  if (d.alerts) {
    const { channels, publicUrl } = d.alerts;
    await work(ALERT_SEND, async (job) => {
      const name = queuedFor.parse(job.data).channel;
      const channel = channels.find((c) => c.name === name);
      if (!channel) {
        // Its settings were removed while the alert was waiting.
        log.warn({ channel: name, job_id: job.id }, 'alert_channel_gone');
        return;
      }
      const message = messageOf(alertSchema.parse(job.data), d.zone, publicUrl);
      return deliver(d.pool, channel, message, job.signal);
    });
  }
  const once = (key: string) => ({ tz: 'UTC', singletonKey: key });
  await boss.schedule(DEADLINE_PASS, '* * * * *', null, once(DEADLINE_PASS));
  await boss.schedule(PRUNE, '17 4 * * *', null, once(PRUNE));
  // The first pass does not wait for the next full minute.
  await boss.send(DEADLINE_PASS, {}, { singletonKey: DEADLINE_PASS });
  log.info('worker_started');
}
