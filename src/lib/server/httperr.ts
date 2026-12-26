// SPDX-License-Identifier: AGPL-3.0-or-later

// The error envelope of SPEC.md: {"error": code, "message", "request_id"}. Internal errors
// never reach clients: every error goes through errorResponse, which logs the inner one.

import type { ErrorCode } from '../jobs/schema.ts';
import { jsonResponse } from './json.ts';
import { log } from './log.ts';

export class HttpErr extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly inner: unknown;
  readonly headers: Record<string, string>;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    opts: { inner?: unknown; headers?: Record<string, string> } = {}
  ) {
    super(message);
    this.name = 'HttpErr';
    this.status = status;
    this.code = code;
    this.inner = opts.inner;
    this.headers = opts.headers ?? {};
  }
}

export const badRequest = (code: ErrorCode, msg: string) => new HttpErr(400, code, msg);
export const unauthorized = () => new HttpErr(401, 'unauthorized', 'sign-in required');
export const forbidden = (msg: string) => new HttpErr(403, 'forbidden', msg);
export const jobNotFound = () => new HttpErr(404, 'job_not_found', 'job not found');
export const outputNotFound = () => new HttpErr(404, 'output_not_found', 'the run kept no output');
export const internal = (inner?: unknown) =>
  new HttpErr(500, 'internal', 'internal error', { inner: inner ?? null });

/** Renders err as the envelope: an HttpErr as it is, anything else as a 500, logged. */
export function errorResponse(err: unknown, requestId: string): Response {
  const e = err instanceof HttpErr ? err : internal(err);
  if (e.status >= 500) {
    // The inner error goes through safeErr: its message never reaches the line.
    log.error(
      { code: e.code, status: e.status, err: e.inner ?? e, request_id: requestId },
      'request_failed'
    );
  } else {
    log.debug({ code: e.code, status: e.status, request_id: requestId }, 'request_error');
  }
  const body = { error: e.code, message: e.message, request_id: requestId };
  return jsonResponse(body, e.status, { ...e.headers, 'Cache-Control': 'no-store' });
}
