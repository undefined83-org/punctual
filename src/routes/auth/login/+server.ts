// SPDX-License-Identifier: AGPL-3.0-or-later

// GET /auth/login?returnTo=/path: starts sign-in. 503 when it is not configured.

import { empty, redirect, toWebResponse } from '@punctual/auth';
import { rt } from '#lib/server/app.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
  const { signIn } = rt();
  if (!signIn) return toWebResponse(empty(503));
  const { location, setCookie } = signIn.flow.start({ returnTo: url.searchParams.get('returnTo') });
  return toWebResponse(redirect(location, [setCookie]));
};
