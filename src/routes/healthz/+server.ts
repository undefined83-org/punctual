// SPDX-License-Identifier: AGPL-3.0-or-later

// GET /healthz: liveness, without sign-in.

import { rt } from '#lib/server/app.ts';
import { jsonResponse } from '#lib/server/json.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => jsonResponse({ ok: true, revision: rt().revision });
