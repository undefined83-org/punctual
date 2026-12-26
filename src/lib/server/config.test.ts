// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';
import { loadConfig, withProcessEnv } from './config.ts';

const DB = { PUNCTUAL_DATABASE_URL: 'postgres://u@h/db' };

it('starts with only a database: no sign-in, no alerts', () => {
  expect(loadConfig(DB)).toMatchObject({
    signIn: null,
    alerts: null,
    worker: true,
    timeZone: 'UTC'
  });
});

it('refuses half a sign-in, half an alert channel and an unknown zone, naming the setting', () => {
  const half = (env: Record<string, string>) => () => loadConfig({ ...DB, ...env });
  expect(half({ PUNCTUAL_OIDC_ISSUER: 'https://id.example' })).toThrow('PUNCTUAL_OIDC_CLIENT_ID');
  const url = { PUNCTUAL_PUSH_URL: 'https://push.example' };
  expect(half({ PUNCTUAL_PUSH_TOKEN: 't' })).toThrow('PUNCTUAL_PUSH_URL');
  expect(half(url)).toThrow('PUNCTUAL_PUSH_TOKEN');
  expect(half({ ...url, PUNCTUAL_PUSH_TOKEN: 't' })).toThrow('PUNCTUAL_PUBLIC_URL');
  expect(half({ PUNCTUAL_TIME_ZONE: 'Mars/Base' })).toThrow('PUNCTUAL_TIME_ZONE');
});

it('refuses a setting it does not know, naming it and not its value', () => {
  const typo = () => loadConfig({ ...DB, PUNCTUAL_TIMEZONE: 'Europe/Paris' });
  expect(typo).toThrow('PUNCTUAL_TIMEZONE: unknown setting');
  expect(typo).not.toThrow('Europe/Paris');
});

it('sees a misspelt setting that SvelteKit does not hand over', () => {
  const env = withProcessEnv(DB, { ...DB, PUNCTUAL_TIMEZONE: 'Europe/Paris' });
  expect(() => loadConfig(env)).toThrow('PUNCTUAL_TIMEZONE: unknown setting');
});

it('ignores what Kubernetes adds for a Service called punctual', () => {
  const links = {
    PUNCTUAL_SERVICE_HOST: '10.0.0.1',
    PUNCTUAL_SERVICE_PORT_HTTPS: '443',
    PUNCTUAL_PORT: 'tcp://10.0.0.1:443',
    PUNCTUAL_PORT_443_TCP_ADDR: '10.0.0.1'
  };
  expect(() => loadConfig({ ...DB, ...links })).not.toThrow();
});

it('accepts every setting the live deployment has, and a return address only when it is ours', () => {
  const https = 'https://id.example/x';
  const live = (redirect: string) => () =>
    loadConfig({
      ...DB,
      PUNCTUAL_PUBLIC_URL: 'https://jobs.example',
      PUNCTUAL_SESSION_KEY: Buffer.alloc(32, 1).toString('base64'),
      PUNCTUAL_OIDC_ISSUER: 'https://id.example',
      PUNCTUAL_OIDC_CLIENT_ID: 'id',
      PUNCTUAL_OIDC_CLIENT_SECRET: 'secret',
      PUNCTUAL_OIDC_AUTHORIZE_ENDPOINT: https,
      PUNCTUAL_OIDC_TOKEN_ENDPOINT: https,
      PUNCTUAL_OIDC_JWKS_URI: https,
      PUNCTUAL_OIDC_OPERATOR_SUBJECT: '1',
      PUNCTUAL_OIDC_REDIRECT_URI: redirect
    });
  expect(live('https://jobs.example/auth/callback')).not.toThrow();
  expect(live('https://other.example/auth/callback')).toThrow('PUNCTUAL_OIDC_REDIRECT_URI');
});

it('takes any mix of alert channels, and refuses half of one', () => {
  const signIn = {
    PUNCTUAL_PUBLIC_URL: 'https://jobs.example',
    PUNCTUAL_SESSION_KEY: Buffer.alloc(32, 1).toString('base64'),
    PUNCTUAL_OIDC_ISSUER: 'https://id.example',
    PUNCTUAL_OIDC_CLIENT_ID: 'id',
    PUNCTUAL_OIDC_CLIENT_SECRET: 'secret',
    PUNCTUAL_OIDC_AUTHORIZE_ENDPOINT: 'https://id.example/x',
    PUNCTUAL_OIDC_TOKEN_ENDPOINT: 'https://id.example/x',
    PUNCTUAL_OIDC_JWKS_URI: 'https://id.example/x',
    PUNCTUAL_OIDC_OPERATOR_SUBJECT: '1'
  };
  const alerts = (env: Record<string, string>) => loadConfig({ ...DB, ...signIn, ...env }).alerts;
  expect(alerts({ PUNCTUAL_NTFY_URL: 'https://ntfy.sh/my-jobs' })).toMatchObject({
    publicUrl: 'https://jobs.example',
    ntfy: { url: 'https://ntfy.sh/my-jobs' },
    push: null,
    telegram: null
  });
  expect(() => alerts({ PUNCTUAL_NTFY_URL: 'https://ntfy.sh' })).toThrow('PUNCTUAL_NTFY_URL');
  expect(() => alerts({ PUNCTUAL_TELEGRAM_CHAT_ID: '5' })).toThrow('PUNCTUAL_TELEGRAM_BOT_TOKEN');
  expect(() => alerts({ PUNCTUAL_TELEGRAM_BOT_TOKEN: '1:a' })).toThrow('PUNCTUAL_TELEGRAM_CHAT_ID');
  const url = { PUNCTUAL_WEBHOOK_URL: 'https://hooks.example' };
  expect(() => alerts({ ...url, PUNCTUAL_WEBHOOK_SECRET: 'short' })).toThrow(
    'PUNCTUAL_WEBHOOK_SECRET'
  );
});
