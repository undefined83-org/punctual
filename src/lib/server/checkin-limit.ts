// SPDX-License-Identifier: AGPL-3.0-or-later

// Per-key check-in rate limit with a bounded negative cache so sprayed unknown keys
// neither grow memory without bound nor repeatedly query PostgreSQL.

import { LRUCache } from 'lru-cache';
import { RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';

export interface CheckinGuard {
  /** True when the key was recently seen to not exist in the database. */
  isKnownUnknown(key: string): boolean;
  /** Consumes one point for `key`; returns Retry-After seconds when over the limit. */
  consume(key: string): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }>;
  /** Drops a missing key from the rate limiter and records it in the bounded negative cache. */
  markUnknown(key: string): Promise<void>;
}

export function createCheckinGuard(
  opts: { points?: number; durationSeconds?: number; maxUnknownKeys?: number } = {}
): CheckinGuard {
  const durationSeconds = opts.durationSeconds ?? 60;
  const limiter = new RateLimiterMemory({
    points: opts.points ?? 60,
    duration: durationSeconds
  });
  const unknownKeys = new LRUCache<string, true>({
    max: opts.maxUnknownKeys ?? 4096,
    ttl: durationSeconds * 1000
  });

  return {
    isKnownUnknown(key: string): boolean {
      return unknownKeys.has(key);
    },
    async consume(key: string) {
      try {
        await limiter.consume(key);
        return { allowed: true as const };
      } catch (err) {
        if (!(err instanceof RateLimiterRes)) throw err;
        return {
          allowed: false as const,
          retryAfterSeconds: Math.max(1, Math.ceil(err.msBeforeNext / 1000))
        };
      }
    },
    async markUnknown(key: string): Promise<void> {
      await limiter.delete(key);
      unknownKeys.set(key, true);
    }
  };
}
