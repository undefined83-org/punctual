// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { applySecurityHeaders } from './security-headers.ts';

describe('applySecurityHeaders', () => {
  it('leaves the policy of a page to SvelteKit, which adds the nonce', () => {
    const h = new Headers();
    applySecurityHeaders(h, { page: true });
    expect(h.get('x-content-type-options')).toBe('nosniff');
    expect(h.get('referrer-policy')).toBe('same-origin');
    expect(h.has('content-security-policy')).toBe(false);
    expect(h.has('cache-control')).toBe(false);
  });

  it('locks down other answers and keeps what the route set', () => {
    const h = new Headers({ 'cache-control': 'private, no-cache' });
    applySecurityHeaders(h, { page: false });
    expect(h.get('content-security-policy')).toContain("default-src 'none'");
    expect(h.get('cache-control')).toBe('private, no-cache');
  });
});
