// SPDX-License-Identifier: AGPL-3.0-or-later

// GET /auth/callback: finishes sign-in. Every exit clears the login cookie.
// A refused or failed sign-in returns to / with `?signin=refused` or `failed`.

import { AuthError, clearCookie, empty, redirect, toWebResponse } from '@punctual/auth';
import { rt } from '#lib/server/app.ts';
import { log } from '#lib/server/log.ts';
import { LOGIN_COOKIE } from '#lib/server/sign-in.ts';
import type { RequestHandler } from './$types';

const cleared = clearCookie(LOGIN_COOKIE);

export const GET: RequestHandler = async ({ request, url }) => {
  const { signIn } = rt();
  if (!signIn) return toWebResponse(empty(503, [cleared]));
  try {
    const { identity, returnTo } = await signIn.flow.callback(request, url, {
      identify: true,
      consume: signIn.consume
    });
    const session = await signIn.admit(identity);
    if (!session) {
      log.warn('sign_in_refused');
      return toWebResponse(redirect('/?signin=refused', [cleared]));
    }
    return toWebResponse(redirect(returnTo ?? '/', [session, cleared]));
  } catch (err) {
    if (err instanceof AuthError) {
      log.warn({ err, status: err.status }, 'sign_in_failed');
      return toWebResponse(redirect('/?signin=failed', [cleared]));
    }
    log.error({ err }, 'sign_in_error');
    return toWebResponse(empty(500, [cleared]));
  }
};
