// SPDX-License-Identifier: AGPL-3.0-or-later

import { rt } from '#lib/server/app.ts';
import { jsonResponse } from '#lib/server/json.ts';
import { log } from '#lib/server/log.ts';
import { schemaAtHead } from '#lib/server/migrate.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
  const { config, pool } = rt();
  try {
    if (await schemaAtHead(pool, config.migrationsPath)) {
      return jsonResponse({ ok: true });
    }
  } catch (err) {
    log.warn({ err }, 'readiness_schema_check_failed');
  }
  return jsonResponse({ ok: false }, 503);
};
