// SPDX-License-Identifier: AGPL-3.0-or-later

// Alerts (SPEC.md "Rules" 5, "Alert channel"): what is queued, and its delivery.

import type pg from 'pg';
import { z } from 'zod';
import { alertText } from './alert-text.ts';
import { log } from './log.ts';

const instant = z.iso.datetime();
const aboutJob = { id: z.uuid(), jobId: z.uuid(), name: z.string(), zone: z.string().nullable() };

/** One queued alert. `id` makes a repeated delivery ring once. */
export const alertSchema = z.discriminatedUnion('kind', [
  z.object({
    ...aboutJob,
    kind: z.literal('missed'),
    dueAt: instant,
    graceSeconds: z.int()
  }),
  z.object({ ...aboutJob, kind: z.literal('failed'), at: instant, exitCode: z.int().nullable() }),
  z.object({ ...aboutJob, kind: z.literal('recovered'), at: instant }),
  z.object({
    id: z.uuid(),
    kind: z.literal('outage'),
    from: instant,
    to: instant,
    jobs: z.int()
  }),
  z.object({ id: z.uuid(), kind: z.literal('test') })
]);
export type Alert = z.infer<typeof alertSchema>;

/** Which channel a queued alert is for. Alerts queued before there were several went to `push`. */
export const queuedFor = z.object({ channel: z.string().default('push') });

/** Queues an alert in the caller's transaction. Null while no channel is set. */
export type QueueAlert = ((client: pg.PoolClient, alert: Alert) => Promise<void>) | null;

export interface AlertMessage {
  /** The alert's id, the same however often it is sent. */
  id: string;
  kind: Alert['kind'];
  title: string;
  message: string;
  /** The job's page. */
  link: string;
}

export interface AlertChannel {
  /** Names the channel in the queue and in the log. */
  readonly name: string;
  send(m: AlertMessage, signal?: AbortSignal): Promise<void>;
}

export interface Alerts {
  /** The screen's own address, which alerts link to. */
  publicUrl: string;
  channels: AlertChannel[];
}

/** The message for an alert. `zone` is used when the job's schedule names none. */
export function messageOf(alert: Alert, zone: string, publicUrl: string): AlertMessage {
  return {
    id: alert.id,
    kind: alert.kind,
    ...alertText(alert, zone),
    link: 'jobId' in alert ? `${publicUrl}/?job=${alert.jobId}` : `${publicUrl}/`
  };
}

/** Delivers a queued alert, unless an earlier attempt already did. */
export async function deliver(
  pool: pg.Pool,
  channel: AlertChannel,
  message: AlertMessage,
  signal?: AbortSignal
): Promise<'sent' | 'already_sent'> {
  const client = await pool.connect();
  let locked = false;
  let broken: Error | undefined;
  try {
    // Serialize concurrent deliveries of the same alert id across workers; session locks
    // release automatically if the process dies, so an interrupted attempt is still retried.
    await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [message.id]);
    locked = true;
    const { rowCount } = await client.query('SELECT 1 FROM alerts_sent WHERE id = $1', [
      message.id
    ]);
    if (rowCount) return 'already_sent';
    await channel.send(message, signal);
    try {
      await client.query('INSERT INTO alerts_sent (id) VALUES ($1) ON CONFLICT DO NOTHING', [
        message.id
      ]);
    } catch (err) {
      broken = err instanceof Error ? err : new Error('alert_record_failed');
      // The send already succeeded; retry recording once on a fresh connection, and do not
      // throw so the queue does not re-send an alert that was already delivered.
      try {
        await pool.query('INSERT INTO alerts_sent (id) VALUES ($1) ON CONFLICT DO NOTHING', [
          message.id
        ]);
      } catch (retryErr) {
        log.error(
          { err: retryErr, alert_id: message.id, channel: channel.name },
          'alert_record_failed'
        );
      }
    }
    return 'sent';
  } finally {
    if (locked && !broken) {
      try {
        await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [message.id]);
      } catch (unlockErr) {
        broken = unlockErr instanceof Error ? unlockErr : new Error('alert_unlock_failed');
      }
    }
    client.release(broken);
  }
}
