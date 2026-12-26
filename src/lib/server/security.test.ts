// SPDX-License-Identifier: AGPL-3.0-or-later

import { safeReturnTo } from '@punctual/auth';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MAX_BODY_BYTES, readBody } from './api.ts';
import { createCheckinGuard } from './checkin-limit.ts';
import { HttpErr } from './httperr.ts';
import { routeSection } from './route-guard.ts';
import { excludedReturnPaths } from './sign-in.ts';

const url = (path: string) => new URL(`https://app.example${path}`);

describe('routeSection', () => {
  it('classifies locale-prefixed and percent-encoded API paths as api', () => {
    const matchedCases = [
      ['/api/v1/jobs', '/api/v1/jobs'],
      ['/api/v1/jobs', '/%61pi/v1/jobs'],
      ['/api/v1/jobs', '/en-GB/api/v1/jobs'],
      ['/api/v1/jobs', '/en-gb/api/v1/jobs'],
      ['/api/v1/jobs', '/en-GB/%61pi/v1/jobs'],
      ['/api/v1/jobs', '//en-GB/api/v1/jobs'],
      ['/(group)/api/v1/jobs', '/en-GB/api/v1/jobs']
    ] as const;
    for (const [routeId, path] of matchedCases) {
      expect(routeSection(routeId, url(path)), `${routeId} ${path}`).toBe('api');
    }

    const unmatchedCases = [
      '/api/nothing',
      '/%61pi/nothing',
      '/en-GB/api/nothing',
      '/en-gb/api/nothing',
      '/en-GB/%61pi/nothing',
      '//api/nothing',
      '//en-GB/api/nothing'
    ];
    for (const path of unmatchedCases) {
      expect(routeSection(null, url(path)), path).toBe('api');
    }
  });

  it('classifies non-page and page paths accurately after delocalization', () => {
    expect(routeSection('/auth/login', url('/en-GB/auth/login'))).toBe('auth');
    expect(routeSection('/in/[key]/[[action]]', url('/en-GB/in/abc'))).toBe('in');
    expect(routeSection(null, url('/en-GB/healthz'))).toBe('healthz');
    expect(routeSection('/', url('/'))).toBe('');
    expect(routeSection('/', url('/en-GB'))).toBe('');
    expect(routeSection(null, url('/en-GB/unknown'))).toBe('unknown');
    expect(routeSection(null, url('/%E0%A4%A/bad'))).toBe('%E0%A4%A');
  });
});

describe('readBody', () => {
  const schema = z.object({ name: z.string() });

  it('accepts valid JSON within the limit', async () => {
    const req = new Request('https://app.example/api/v1/jobs', {
      method: 'POST',
      body: JSON.stringify({ name: 'backup' })
    });
    expect(await readBody(req, schema)).toEqual({ name: 'backup' });
  });

  it('rejects oversized bodies via Content-Length and via streamed chunks', async () => {
    const big = JSON.stringify({ name: 'a'.repeat(MAX_BODY_BYTES + 1) });
    const withLength = new Request('https://app.example/api/v1/jobs', {
      method: 'POST',
      headers: { 'content-length': String(Buffer.byteLength(big)) },
      body: big
    });
    await expect(readBody(withLength, schema)).rejects.toMatchObject({
      status: 413,
      code: 'invalid_body'
    });

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(big.slice(0, MAX_BODY_BYTES)));
        controller.enqueue(new TextEncoder().encode(big.slice(MAX_BODY_BYTES)));
        controller.close();
      }
    });
    const streamed = new Request('https://app.example/api/v1/jobs', {
      method: 'POST',
      body: stream,
      duplex: 'half'
    } as RequestInit);
    await expect(readBody(streamed, schema)).rejects.toBeInstanceOf(HttpErr);
    const err = await readBody(
      new Request('https://app.example/api/v1/jobs', {
        method: 'POST',
        body: new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new Uint8Array(MAX_BODY_BYTES + 1));
            c.close();
          }
        }),
        duplex: 'half'
      } as RequestInit),
      schema
    ).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 413, code: 'invalid_body' });
  });
});

describe('createCheckinGuard', () => {
  it('limits known keys and bounds negative caching for sprayed unknown keys', async () => {
    const guard = createCheckinGuard({ points: 2, durationSeconds: 60, maxUnknownKeys: 3 });
    expect(await guard.consume('known-key')).toEqual({ allowed: true });
    expect(await guard.consume('known-key')).toEqual({ allowed: true });
    const limited = await guard.consume('known-key');
    expect(limited.allowed).toBe(false);
    if (!limited.allowed) expect(limited.retryAfterSeconds).toBeGreaterThan(0);

    for (const k of ['u1', 'u2', 'u3', 'u4']) {
      expect(guard.isKnownUnknown(k)).toBe(false);
      expect(await guard.consume(k)).toEqual({ allowed: true });
      await guard.markUnknown(k);
      expect(guard.isKnownUnknown(k)).toBe(true);
    }
    // Bounded LRU evicted the oldest unknown key while keeping the most recent ones.
    expect(guard.isKnownUnknown('u1')).toBe(false);
    expect(guard.isKnownUnknown('u4')).toBe(true);
  });
});

describe('excludedReturnPaths', () => {
  it('blocks /auth, /api, /in and their locale-prefixed forms while allowing app pages', () => {
    const exclude = excludedReturnPaths();
    const check = (value: string) =>
      safeReturnTo(value, { publicUrl: 'https://app.example', exclude });
    for (const blocked of [
      '/auth/login',
      '/api/v1/jobs',
      '/in/aaaaaaaaaaaaaaaaaaaaaa',
      '/en-GB/auth/login',
      '/en-gb/auth/login',
      '/en-GB/api/v1/jobs',
      '/en-GB/in/aaaaaaaaaaaaaaaaaaaaaa'
    ]) {
      expect(check(blocked), blocked).toBeNull();
    }
    expect(check('/?range=week')).toBe('/?range=week');
    expect(check('/en-GB/?range=week')).toBe('/en-GB/?range=week');
  });
});
