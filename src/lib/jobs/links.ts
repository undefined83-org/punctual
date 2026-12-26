// SPDX-License-Identifier: AGPL-3.0-or-later

// The range and the opened job live in the address: /?range=week&job=ID.

/** The part of an address read here; `page.url` is read-only. */
type Address = { searchParams: Pick<URLSearchParams, 'get'> };

export const RANGES = ['day', 'week', '90'] as const;
export type Range = (typeof RANGES)[number];

export const rangeOf = (url: Address): Range =>
  RANGES.find((r) => r === url.searchParams.get('range')) ?? 'day';

export const openJobOf = (url: Address): string | null => url.searchParams.get('job');

export function hrefWith(url: Address, change: { range?: Range; job?: string | null }): string {
  const range = change.range ?? rangeOf(url);
  const job = change.job === undefined ? openJobOf(url) : change.job;
  const query = new URLSearchParams();
  if (range !== 'day') query.set('range', range);
  if (job) query.set('job', job);
  return query.size ? `/?${query}` : '/';
}
