// SPDX-License-Identifier: AGPL-3.0-or-later

// Every request gets an id. /api/v1 needs the operator's session, and writes there must
// come from this site's own pages. Pages carry their language.

import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { isSameOrigin } from '@punctual/auth';
import * as env from '$app/env/private';
import { getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { initApp, rt } from '#lib/server/app.ts';
import { withProcessEnv } from '#lib/server/config.ts';
import { errorResponse, forbidden, unauthorized } from '#lib/server/httperr.ts';
import { log } from '#lib/server/log.ts';
import { requestIdFor } from '#lib/server/requestid.ts';
import { routeSection } from '#lib/server/route-guard.ts';
import { applySecurityHeaders } from '#lib/server/security-headers.ts';

export const init: ServerInit = async () => {
  try {
    await initApp(withProcessEnv(env));
  } catch (err) {
    // Logged here, where a ConfigError's own class is known, so its message (the variable's name) is kept.
    log.fatal({ err }, 'init_failed');
    throw err;
  }
};

/** First path segments that answer without a page. */
const NOT_PAGES = new Set(['auth', 'health', 'healthz', 'in', 'readyz']);

export const handle: Handle = async ({ event, resolve }) => {
  event.locals.requestId = requestIdFor(event.request.headers);
  const first = routeSection(event.route.id, event.url);
  let response: Response;
  if (first === 'api') response = await handleApi({ event, resolve });
  else if (NOT_PAGES.has(first)) response = await resolve(event);
  else response = await handlePage({ event, resolve });
  applySecurityHeaders(response.headers, { page: first !== 'api' && !NOT_PAGES.has(first) });
  response.headers.set('X-Request-Id', event.locals.requestId);
  return response;
};

const handleApi: Handle = async ({ event, resolve }) => {
  const { signIn } = rt();
  try {
    if (!signIn || !(await signIn.signedIn(event.request.headers))) throw unauthorized();
    if (!isSameOrigin(event.request, signIn.publicUrl)) throw forbidden('cross-site request');
  } catch (err) {
    return errorResponse(err, event.locals.requestId);
  }
  // Unknown API paths get plain text, not the HTML error page.
  if (event.route.id === null) {
    return new Response('not found\n', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
  return resolve(event);
};

/** Pages carry their language and text direction on <html>. */
const handlePage: Handle = ({ event, resolve }) =>
  paraglideMiddleware(event.request, ({ request, locale }) =>
    resolve(
      { ...event, request },
      {
        transformPageChunk: ({ html }) =>
          html.replace('%lang%', locale).replace('%dir%', getTextDirection(locale))
      }
    )
  );

export const handleError: HandleServerError = ({ kind, error, event }) => {
  // "unknown" is an unexpected error; the other kinds carry the status they answer with.
  if (kind === 'unknown' || error.status >= 500) {
    log.error(
      { err: error, route: event.route.id, request_id: event.locals.requestId },
      'unhandled_request_error'
    );
  }
};
