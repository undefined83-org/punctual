// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSignIn, LOGIN_COOKIE, SESSION_COOKIE } from '../../src/lib/server/sign-in.ts';
import { spin, type Postgres } from './fixtures/postgres.ts';
import { startServer, type TestServer } from './fixtures/server.ts';
import { begin, CONFIG, cookies, operatorCookie, pair, SIGN_IN_ENV } from './fixtures/sign-in.ts';

let pg: Postgres;
beforeAll(async () => {
  pg = await spin();
});
afterAll(() => pg?.pool.end());

describe('sign-in', () => {
  it('admits the operator and ends the session on sign-out', async () => {
    const first = await begin(pg.pool, '42');
    expect(first.authorize.searchParams.get('code_challenge_method')).toBe('S256');
    const done = await first.finish();
    expect(done.returnTo).toBe('/?range=week');
    const session = await first.signIn.admit(done.identity);
    expect(session).toMatch(/; HttpOnly; Secure; SameSite=Lax/);
    const headers = cookies(pair(session ?? ''));
    expect(await first.signIn.signedIn(headers)).toBe(true);
    // A doubled cookie is refused: a sibling subdomain could have planted one of them.
    const doubled = cookies(pair(session ?? ''), await operatorCookie(pg.pool));
    expect(await first.signIn.signedIn(doubled)).toBe(false);
    await first.signIn.sessions.revoke({ headers });
    expect(await first.signIn.signedIn(headers)).toBe(false);
  });

  it('refuses anyone else and a replayed callback', async () => {
    const other = await begin(pg.pool, '43');
    expect(await other.signIn.admit((await other.finish()).identity)).toBeNull();
    expect(await other.signIn.admit(undefined)).toBeNull();
    await expect(other.finish()).rejects.toMatchObject({ code: 'invalid_login_state' });
  });

  it('ends existing sessions when the configured operator changes', async () => {
    const headers = cookies(await operatorCookie(pg.pool));
    const next = createSignIn(pg.pool, { ...CONFIG, operatorSubject: '44' });
    expect(await createSignIn(pg.pool, CONFIG).signedIn(headers)).toBe(true);
    expect(await next.signedIn(headers)).toBe(false);
  });
});

describe('sign-in routes', () => {
  let server: TestServer;
  let session: string;
  const get = (path: string, cookie = '') =>
    fetch(server.url + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });

  beforeAll(async () => {
    session = await operatorCookie(pg.pool);
    server = await startServer(pg.url, SIGN_IN_ENV);
  });
  afterAll(() => server?.stop());

  it('sends the browser to the provider with the configured callback', async () => {
    const res = await get('/auth/login?returnTo=https://evil.example');
    expect(res.status).toBe(302);
    const to = new URL(res.headers.get('location') ?? '');
    expect(to.origin).toBe(CONFIG.issuer);
    expect(to.searchParams.get('redirect_uri')).toBe('https://app.example/auth/callback');
    expect(res.headers.get('set-cookie')).toContain(`${LOGIN_COOKIE}=`);
  });

  it('turns a callback without its cookie into a failed sign-in', async () => {
    const res = await get('/auth/callback?code=c&state=s');
    expect(res.headers.get('location')).toBe('/?signin=failed');
  });

  it('answers 401 without a session on every API route, however it is spelled', async () => {
    const paths = [
      '/api/v1/jobs',
      '/%61pi/v1/jobs',
      '/en-GB/api/v1/jobs',
      '/en-gb/api/v1/jobs',
      '/en-GB/%61pi/v1/jobs',
      '/api/v1/jobs/x',
      '/api/v1/jobs/x/runs',
      '/api/nothing',
      '/en-GB/api/nothing'
    ];
    for (const path of paths) expect((await get(path)).status, path).toBe(401);
    expect((await get('/api/v1/jobs', `${SESSION_COOKIE}=forged.forged`)).status).toBe(401);
    const ok = await get('/api/v1/jobs', session);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
    expect(ok.headers.get('x-frame-options')).toBe('DENY');
    expect(ok.headers.get('referrer-policy')).toBe('same-origin');
    expect(ok.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect((await get('/api/nothing', session)).status).toBe(404);
  });

  it('refuses writes from another site, and signs out from this one', async () => {
    const send = (path: string, origin?: string) =>
      fetch(server.url + path, {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie: session, ...(origin ? { origin } : {}) }
      });
    expect((await send('/api/v1/jobs', 'https://evil.example')).status).toBe(403);
    expect((await send('/en-GB/api/v1/jobs', 'https://evil.example')).status).toBe(403);
    expect((await send('/en-GB/%61pi/v1/jobs', 'https://evil.example')).status).toBe(403);
    expect((await send('/api/v1/jobs')).status).toBe(403);
    expect((await send('/api/v1/jobs', CONFIG.publicUrl)).status).toBe(400);
    expect((await send('/auth/logout', 'https://evil.example')).status).toBe(403);
    expect((await get('/api/v1/jobs', session)).status).toBe(200);
    expect((await send('/auth/logout', CONFIG.publicUrl)).status).toBe(303);
    expect((await get('/api/v1/jobs', session)).status).toBe(401);
  });

  it('without sign-in settings answers 503 to sign-in and 401 to the API', async () => {
    const off = await startServer(pg.url);
    try {
      expect((await fetch(off.url + '/auth/login')).status).toBe(503);
      expect((await fetch(off.url + '/api/v1/jobs')).status).toBe(401);
    } finally {
      await off.stop();
    }
  });
});
