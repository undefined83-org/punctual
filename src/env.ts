// SPDX-License-Identifier: AGPL-3.0-or-later

// The environment variables the app reads. SvelteKit 3 gives `$app/env/private`
// only the names listed here, so a new setting in config.ts also goes in this
// list (env.test.ts compares the two). Every value passes through unchecked:
// config.ts validates them and names the one that is wrong.

import { defineEnvVars } from '@sveltejs/kit/env';

const unchecked = { schema: (value: string | undefined) => value };

export const variables = defineEnvVars({
  PUNCTUAL_DATABASE_URL: unchecked,
  PUNCTUAL_DISCORD_WEBHOOK_URL: unchecked,
  PUNCTUAL_LISTEN_ADDR: unchecked,
  PUNCTUAL_LOG_LEVEL: unchecked,
  PUNCTUAL_MIGRATIONS_PATH: unchecked,
  PUNCTUAL_NTFY_TOKEN: unchecked,
  PUNCTUAL_NTFY_URL: unchecked,
  PUNCTUAL_OIDC_AUTHORIZE_ENDPOINT: unchecked,
  PUNCTUAL_OIDC_CLIENT_ID: unchecked,
  PUNCTUAL_OIDC_CLIENT_SECRET: unchecked,
  PUNCTUAL_OIDC_ISSUER: unchecked,
  PUNCTUAL_OIDC_JWKS_URI: unchecked,
  PUNCTUAL_OIDC_OPERATOR_SUBJECT: unchecked,
  PUNCTUAL_OIDC_REDIRECT_URI: unchecked,
  PUNCTUAL_OIDC_TOKEN_ENDPOINT: unchecked,
  PUNCTUAL_PUBLIC_URL: unchecked,
  PUNCTUAL_PUSH_TOKEN: unchecked,
  PUNCTUAL_PUSH_URL: unchecked,
  PUNCTUAL_SESSION_KEY: unchecked,
  PUNCTUAL_SLACK_WEBHOOK_URL: unchecked,
  PUNCTUAL_TELEGRAM_BOT_TOKEN: unchecked,
  PUNCTUAL_TELEGRAM_CHAT_ID: unchecked,
  PUNCTUAL_TIME_ZONE: unchecked,
  PUNCTUAL_WEBHOOK_SECRET: unchecked,
  PUNCTUAL_WEBHOOK_URL: unchecked,
  PUNCTUAL_WORKER: unchecked,
  REVISION: unchecked
});
