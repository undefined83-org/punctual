// SPDX-License-Identifier: AGPL-3.0-or-later

// What a job printed, sent as the body of its check-in. Nothing here may cost the
// check-in itself: a body that breaks off, stalls or is too big only loses output.

import { stripVTControlCharacters } from 'node:util';
import type pg from 'pg';
import { redactSecrets, REDACTED } from './secret-redaction.ts';

/** Characters kept of one output, from its end: that is where an error says what went wrong. */
export const KEEP_CHARS = 100_000;
/** Outputs kept for each job: this many of failed runs and this many of the others. */
export const KEEP_RUNS = 100;
/** A longer body is read no further. adapter-node's own limit is the same 512 KiB. */
const READ_BYTES = 524_288;
const READ_MS = 10_000;

export interface Output {
  text: string;
  cut: boolean;
}

/** The body as far as it arrived in time, or null without one. */
export async function readOutput(request: Request, ms = READ_MS): Promise<Output | null> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let cut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), ms);
    timer.unref();
  });
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), stop]);
      if (next === 'late') {
        cut = true;
        break;
      }
      if (next.done) break;
      const chunk = next.value;
      if (chunk.byteLength === 0) continue;
      if (total + chunk.byteLength > READ_BYTES) {
        if (total < READ_BYTES) {
          chunks.push(chunk.subarray(0, READ_BYTES - total));
          total = READ_BYTES;
        }
        cut = true;
        break;
      }
      total += chunk.byteLength;
      chunks.push(chunk);
    }
  } catch {
    cut = true; // the sender went away, or the body is over the limit
  } finally {
    clearTimeout(timer);
    if (cut) {
      void reader.cancel().catch(() => {
        // The rest of the body is dropped on purpose; the sender may already be gone.
      });
    } else {
      reader.releaseLock();
    }
  }
  const text = Buffer.concat(chunks, total).toString('utf8');
  return text ? { text, cut } : null;
}

/** Readable text without secrets. Redacted before it is shortened, so no secret is cut in half. */
export function cleanOutput(raw: Output, key: string): Output | null {
  const plain = stripVTControlCharacters(raw.text).replaceAll('\0', '').replace(/\r\n?/g, '\n');
  const { text } = redactSecrets(plain.replaceAll(key, REDACTED));
  const kept = text.trimEnd();
  if (!kept) return null;
  if (kept.length <= KEEP_CHARS) return { text: kept, cut: raw.cut };
  // Never starts with the second half of a surrogate pair.
  return { text: kept.slice(-KEEP_CHARS).replace(/^[\udc00-\udfff]/, ''), cut: true };
}

/** Stores a run's output and drops the job's oldest ones, in the check-in's transaction. */
export async function keepOutput(
  c: pg.PoolClient,
  run: { id: number; jobId: string; failed: boolean },
  output: Output
): Promise<void> {
  await c.query(
    `INSERT INTO run_output (run_id, job_id, failed, output, cut) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (run_id) DO UPDATE
       SET failed = excluded.failed, output = excluded.output, cut = excluded.cut`,
    [run.id, run.jobId, run.failed, output.text, output.cut]
  );
  await c.query(
    `DELETE FROM run_output WHERE run_id IN (
       SELECT run_id FROM run_output WHERE job_id = $1 AND failed = $2
        ORDER BY run_id DESC OFFSET $3)`,
    [run.jobId, run.failed, KEEP_RUNS]
  );
}

/** A run's output, or null when the job has no such run or the run kept none. */
export async function readRunOutput(
  pool: pg.Pool,
  jobId: string,
  runId: number
): Promise<{ output: string; cut: boolean } | null> {
  const { rows } = await pool.query<{ output: string; cut: boolean }>(
    'SELECT output, cut FROM run_output WHERE run_id = $1 AND job_id = $2',
    [runId, jobId]
  );
  return rows[0] ?? null;
}
