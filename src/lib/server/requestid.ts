// SPDX-License-Identifier: AGPL-3.0-or-later

// Request IDs in the same shape chi's middleware.RequestID produced:
// "<hostname>/<10 random base64 chars>-<6-digit counter>". An incoming
// X-Request-Id is honoured only in a request-id shape (a UUID, 16-64 hex
// digits as ingress generates, or this chi shape): the id is logged and
// stored in audit_log, so arbitrary header text must never reach either.

import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';

const prefix = `${hostname() || 'localhost'}/${randomBytes(12)
  .toString('base64')
  .replace(/[+/]/g, '')
  .slice(0, 10)}`;

const REQUEST_ID =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,64}|[A-Za-z0-9.-]{1,63}\/[A-Za-z0-9]{10}-[0-9]{6})$/i;

let counter = 0;

export function requestIdFor(headers: Headers): string {
  const incoming = headers.get('x-request-id');
  if (incoming && REQUEST_ID.test(incoming)) return incoming;
  counter += 1;
  return `${prefix}-${String(counter).padStart(6, '0')}`;
}
