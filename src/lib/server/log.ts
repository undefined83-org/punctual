// SPDX-License-Identifier: AGPL-3.0-or-later

// The one server logger (structured-logging standard): pino JSON lines on stdout with a string `level`, ISO `time`,
// `service`, a fixed snake_case `msg` and ids in fields. Errors go in `err` through safeErr, which writes a category
// and known codes, never a message or stack. Call as log.error({ err, request_id }, 'request_failed').
// server.js imports this file too, so its lines share the shape. Check-in keys are never passed here.

import pino from 'pino';
import { readLogLevel } from './config.ts';
import { safeErr } from './safe-err.ts';

const level = (v: string | undefined) => {
  const l = (v ?? '').trim().toLowerCase();
  return Object.hasOwn(pino.levels.values, l) || l === 'silent' ? l : 'info';
};

export const log = pino(
  {
    level: level(readLogLevel()),
    base: { service: 'punctual' },
    formatters: { level: (label) => ({ level: label }) },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        'token',
        'password',
        'secret',
        'key',
        'checkin_key',
        '*.token',
        '*.key',
        '*.checkin_key',
        '*.password',
        '*.secret',
        'req.headers.authorization',
        'req.headers.cookie'
      ],
      censor: '[redacted]'
    },
    serializers: { err: safeErr }
  },
  process.stdout
);

/** Sets the minimum level: fatal, error, warn, info (default), debug, trace or silent; anything else means info. */
export function setLogLevel(value: string | undefined): void {
  log.level = level(value);
}
