// SPDX-License-Identifier: AGPL-3.0-or-later

// Browser sign-in with @punctual/auth: an OpenID Connect login with PKCE,
// bound to the browser by a sealed cookie, then a revocable session in
// Postgres. Only the configured operator is admitted.

import {
  loginFlow,
  oidc,
  serverSessions,
  type Fetch,
  type Identity as ProviderIdentity,
  type SessionStore
} from '@punctual/auth';
import type { Pool } from 'pg';
import { locales } from '../paraglide/runtime.js';
import { CALLBACK_PATH, type SignInConfig } from './config.ts';

export const LOGIN_COOKIE = '__Host-punctual-login';
export const SESSION_COOKIE = '__Host-punctual-session';

const EXCLUDED_RETURN_PREFIXES = ['/auth', '/api', '/in'];

export function excludedReturnPaths(): string[] {
  const out = new Set<string>(EXCLUDED_RETURN_PREFIXES);
  for (const locale of locales) {
    for (const variant of [locale, locale.toLowerCase()]) {
      for (const prefix of EXCLUDED_RETURN_PREFIXES) {
        out.add(`/${variant}${prefix}`);
      }
    }
  }
  return [...out];
}

const DAY_SECONDS = 24 * 3600;
const IDLE_SECONDS = 14 * DAY_SECONDS;
const ABSOLUTE_SECONDS = 60 * DAY_SECONDS;

interface SessionData {
  /** auth_session.subject */
  sub: string;
}

interface SessionRow {
  id: string;
  subject: string;
  created_ms: number;
  last_seen_ms: number;
  revoked_ms: number | null;
}

/** auth_session.subject: "issuer|subject". */
export const subjectKey = (issuer: string, subject: string) => `${issuer}|${subject}`;

/**
 * Sessions in Postgres. `get` also checks that the session's person is still the
 * configured operator, so changing the operator ends the old one's sessions.
 */
export function sessionStore(pool: Pool, operatorKey: string): SessionStore<SessionData> {
  return {
    async create(r) {
      // Sessions past their absolute lifetime can never be read again.
      await pool.query(
        "DELETE FROM auth_session WHERE created_at < now() - $1 * interval '1 second'",
        [ABSOLUTE_SECONDS]
      );
      await pool.query(
        `INSERT INTO auth_session (id, subject, created_at, last_seen_at)
         VALUES ($1, $2, to_timestamp($3 / 1000.0), to_timestamp($4 / 1000.0))`,
        [r.id, r.data.sub, r.createdAt, r.lastSeenAt]
      );
    },
    async get(id) {
      const { rows } = await pool.query<SessionRow>(
        `SELECT id, subject,
                (extract(epoch FROM created_at) * 1000)::float8 AS created_ms,
                (extract(epoch FROM last_seen_at) * 1000)::float8 AS last_seen_ms,
                (extract(epoch FROM revoked_at) * 1000)::float8 AS revoked_ms
           FROM auth_session WHERE id = $1 AND subject = $2`,
        [id, operatorKey]
      );
      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        data: { sub: row.subject },
        createdAt: row.created_ms,
        lastSeenAt: row.last_seen_ms,
        ...(row.revoked_ms === null ? {} : { revokedAt: row.revoked_ms })
      };
    },
    async touch(id, lastSeenAt) {
      await pool.query(
        'UPDATE auth_session SET last_seen_at = to_timestamp($2 / 1000.0) WHERE id = $1',
        [id, lastSeenAt]
      );
    },
    async revoke(id, revokedAt) {
      await pool.query(
        `UPDATE auth_session SET revoked_at = to_timestamp($2 / 1000.0)
          WHERE id = $1 AND revoked_at IS NULL`,
        [id, revokedAt]
      );
    }
  };
}

/** Records a sign-in state once: true on first use, false on a replay. */
async function consumeState(pool: Pool, stateHash: string, expiresAt: number): Promise<boolean> {
  await pool.query('DELETE FROM auth_login_state WHERE expires_at < now()');
  const res = await pool.query(
    `INSERT INTO auth_login_state (state_hash, expires_at)
     VALUES ($1, to_timestamp($2 / 1000.0)) ON CONFLICT DO NOTHING`,
    [stateHash, expiresAt]
  );
  return res.rowCount === 1;
}

/** Sign-in for this configuration. `fetch` replaces the provider in tests. */
export function createSignIn(pool: Pool, c: SignInConfig, fetch?: Fetch) {
  const operatorKey = subjectKey(c.issuer, c.operatorSubject);
  const secret = c.sessionKey.toString('base64');
  const flow = loginFlow({
    provider: oidc({
      issuer: c.issuer,
      clientId: c.clientId,
      clientSecret: c.clientSecret,
      authorizationEndpoint: c.authorizeEndpoint,
      tokenEndpoint: c.tokenEndpoint,
      jwksUri: c.jwksUri,
      scopes: ['openid'],
      ...(fetch ? { fetch } : {})
    }),
    publicUrl: c.publicUrl,
    callbackPath: CALLBACK_PATH,
    cookieName: LOGIN_COOKIE,
    secret,
    excludeReturnTo: excludedReturnPaths()
  });
  const sessions = serverSessions<SessionData>({
    cookieName: SESSION_COOKIE,
    secret,
    store: sessionStore(pool, operatorKey),
    idleSeconds: IDLE_SECONDS,
    absoluteSeconds: ABSOLUTE_SECONDS
  });
  return {
    publicUrl: c.publicUrl,
    flow,
    sessions,
    consume: (stateHash: string, expiresAt: number) => consumeState(pool, stateHash, expiresAt),
    /** The session cookie for an admitted identity, or null when it is not the operator. */
    async admit(identity: ProviderIdentity | undefined): Promise<string | null> {
      if (!identity) return null;
      if (subjectKey(identity.issuer, identity.subject) !== operatorKey) return null;
      return (await sessions.create({ sub: operatorKey })).setCookie;
    },
    /** Whether the request carries the operator's session. */
    async signedIn(headers: Headers): Promise<boolean> {
      return (await sessions.read({ headers })) !== null;
    }
  };
}

export type SignIn = ReturnType<typeof createSignIn>;
