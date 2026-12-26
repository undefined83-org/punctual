// SPDX-License-Identifier: AGPL-3.0-or-later

// POST /auth/logout: ends the session. Only this site's own pages may send it.

import { empty, isSameOrigin, redirect, toWebResponse } from '@punctual/auth';
import { rt } from '#lib/server/app.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
  const { signIn } = rt();
  if (!signIn) return toWebResponse(empty(503));
  if (!isSameOrigin(request, signIn.publicUrl)) return toWebResponse(empty(403));
  await signIn.sessions.revoke(request);
  return toWebResponse(redirect('/', [signIn.sessions.clearCookie], 303));
};
