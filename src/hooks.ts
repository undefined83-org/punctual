// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Reroute } from '@sveltejs/kit/hooks';
import { deLocalizeUrl } from '#lib/paraglide/runtime.js';

/** Routes are matched without a language prefix. */
export const reroute: Reroute = ({ url }) => deLocalizeUrl(url).pathname;
