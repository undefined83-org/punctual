// SPDX-License-Identifier: AGPL-3.0-or-later

// A fake identity provider that signs real ID tokens, and the settings that use it.

import { generateKeyPairSync, sign as signBytes } from 'node:crypto';
import type pg from 'pg';
import type { SignInConfig } from '../../../src/lib/server/config.ts';
import { createSignIn } from '../../../src/lib/server/sign-in.ts';

const ISSUER = 'https://id.example';
export const CONFIG: SignInConfig = {
  publicUrl: 'https://app.example',
  issuer: ISSUER,
  clientId: 'client',
  clientSecret: 'placeholder',
  authorizeEndpoint: `${ISSUER}/authorize`,
  tokenEndpoint: `${ISSUER}/token`,
  jwksUri: `${ISSUER}/keys`,
  operatorSubject: '42',
  sessionKey: Buffer.from('test-only-session-key-32-bytes!!')
};

export const SIGN_IN_ENV = {
  PUNCTUAL_PUBLIC_URL: CONFIG.publicUrl,
  PUNCTUAL_SESSION_KEY: CONFIG.sessionKey.toString('base64'),
  PUNCTUAL_OIDC_ISSUER: CONFIG.issuer,
  PUNCTUAL_OIDC_CLIENT_ID: CONFIG.clientId,
  PUNCTUAL_OIDC_CLIENT_SECRET: CONFIG.clientSecret,
  PUNCTUAL_OIDC_AUTHORIZE_ENDPOINT: CONFIG.authorizeEndpoint,
  PUNCTUAL_OIDC_TOKEN_ENDPOINT: CONFIG.tokenEndpoint,
  PUNCTUAL_OIDC_JWKS_URI: CONFIG.jwksUri,
  PUNCTUAL_OIDC_OPERATOR_SUBJECT: CONFIG.operatorSubject
};

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

function idToken(sub: string, nonce: string): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: ISSUER, aud: 'client', sub, nonce, iat: now, exp: now + 300 };
  const body = `${part({ alg: 'RS256', kid: 'k' })}.${part(claims)}`;
  return `${body}.${signBytes('sha256', Buffer.from(body), privateKey).toString('base64url')}`;
}

/** A provider that signs in as `sub`. `nonce` is set from the authorization URL. */
function provider(sub: string) {
  const state = { nonce: '' };
  const answer = (url: string) =>
    url === CONFIG.jwksUri
      ? { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k', alg: 'RS256', use: 'sig' }] }
      : { access_token: 'access', token_type: 'Bearer', id_token: idToken(sub, state.nonce) };
  const fetcher: typeof fetch = async (input) =>
    Response.json(answer(input instanceof Request ? input.url : String(input)));
  return { state, fetcher };
}

export const pair = (setCookie: string) => setCookie.split(';')[0];
export const cookies = (...c: string[]) => new Headers({ cookie: c.join('; ') });

/** Starts a sign-in as `sub`; `finish` answers the provider's callback. */
export async function begin(pool: pg.Pool, sub: string) {
  const p = provider(sub);
  const signIn = createSignIn(pool, CONFIG, p.fetcher);
  const { location, setCookie } = signIn.flow.start({ returnTo: '/?range=week' });
  const authorize = new URL(location);
  p.state.nonce = authorize.searchParams.get('nonce') ?? '';
  const url = `${CONFIG.publicUrl}/auth/callback?code=c&state=${authorize.searchParams.get('state')}`;
  const finish = () =>
    signIn.flow.callback({ method: 'GET', headers: cookies(pair(setCookie)) }, url, {
      identify: true,
      consume: signIn.consume
    });
  return { signIn, authorize, finish };
}

/** The operator's session cookie, as `name=value`. */
export async function operatorCookie(pool: pg.Pool): Promise<string> {
  const attempt = await begin(pool, CONFIG.operatorSubject);
  return pair((await attempt.signIn.admit((await attempt.finish()).identity)) ?? '');
}
