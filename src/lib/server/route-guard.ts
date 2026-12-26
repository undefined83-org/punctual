// SPDX-License-Identifier: AGPL-3.0-or-later

// Which part of the app a request is for, as the router will see it.

import { deLocalizeUrl } from '../paraglide/runtime.js';

function decodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw; // the router answers 400
  }
}

/**
 * The top-level route section for a request, after Paraglide's reroute and percent-decoding.
 * A matched route's id is authoritative; unmatched paths fall back to the de-localized URL
 * so locale-prefixed or percent-encoded API paths (such as /en-GB/api/... or /en-GB/%61pi/...)
 * cannot bypass API authentication or CSRF checks.
 */
export function routeSection(routeId: string | null, url: URL): string {
  if (routeId !== null) {
    return routeId.split('/').find((s) => s.length > 0 && !s.startsWith('(')) ?? '';
  }
  const pathname = deLocalizeUrl(url).pathname;
  const first = pathname.split('/').find((s) => s.length > 0) ?? '';
  return decodeSegment(first);
}
