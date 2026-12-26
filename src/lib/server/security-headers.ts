// SPDX-License-Identifier: AGPL-3.0-or-later

// Headers every answer carries unless its route already set them.

const EVERY_ANSWER: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  // Not 'no-referrer': browsers then send 'Origin: null' with the sign-out form,
  // and its same-origin check refuses it.
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

const NOT_A_PAGE: Readonly<Record<string, string>> = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cache-Control': 'no-store'
};

export function applySecurityHeaders(headers: Headers, opts: { page: boolean }): void {
  const wanted = opts.page ? EVERY_ANSWER : { ...EVERY_ANSWER, ...NOT_A_PAGE };
  for (const [name, value] of Object.entries(wanted)) {
    if (!headers.has(name)) headers.set(name, value);
  }
}
