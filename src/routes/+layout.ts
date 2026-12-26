// SPDX-License-Identifier: AGPL-3.0-or-later

// The UI renders in the browser: the pages read the REST API with the
// session cookie, and nothing is rendered on the server.
export const ssr = false;
export const prerender = false;
export const trailingSlash = 'never';
