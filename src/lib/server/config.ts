// SPDX-License-Identifier: AGPL-3.0-or-later

// Every setting, read from the environment once and checked with zod (SPEC.md § Settings).
// Errors name the variable, never its value.

import { z } from 'zod';
import { validTimeZone } from './cron-gap.ts';
import { TrustedError } from './safe-err.ts';

/** A configuration error. Its message names the variable, never its value, so the log may carry it. */
class ConfigError extends TrustedError {}

export interface SignInConfig {
  /** This app's public origin, without a trailing slash. */
  publicUrl: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  authorizeEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
  /** The provider's subject id of the one operator admitted. */
  operatorSubject: string;
  /** HMAC key for the session and login cookies, at least 32 bytes. */
  sessionKey: Buffer;
}

/** Where alerts go; a channel without settings is null. */
export interface AlertsConfig {
  /** The screen's own address: every alert links to it. */
  publicUrl: string;
  push: { url: string; token: string } | null;
  ntfy: { url: string; token?: string } | null;
  slack: { url: string } | null;
  discord: { url: string } | null;
  telegram: { token: string; chat: string } | null;
  webhook: { url: string; secret: string } | null;
}

export interface Config {
  /** host:port or :port. */
  listenAddr: string;
  databaseUrl: string;
  migrationsPath: string;
  logLevel: string;
  /** Run the pg-boss worker (deadline pass, alert delivery, prunes) in this process. */
  worker: boolean;
  /** The zone in alerts about jobs whose schedule names none. */
  timeZone: string;
  /** Browser sign-in; null when none of its settings is set, and then the API answers 401. */
  signIn: SignInConfig | null;
  /** The alert channels; null when none is set. */
  alerts: AlertsConfig | null;
}

export const DEFAULT_LISTEN_ADDR = ':8080';
export const DEFAULT_LOG_LEVEL = 'info';

type Env = Record<string, string | undefined>;

const text = z.string().min(1).max(1024);
const httpsUrl = z.url({ protocol: /^https$/, error: 'an https URL' });
const httpUrl = z.url({ protocol: /^https?$/, error: 'an http or https URL' });

/** Strict standard base64 (padding required). */
const base64Key = z
  .string()
  .refine((s) => s.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(s), 'base64')
  .transform((s) => Buffer.from(s, 'base64'))
  .refine((b) => b.length >= 32, 'at least 32 bytes once decoded');

export const baseSchema = z.object({
  PUNCTUAL_DATABASE_URL: text.describe('PostgreSQL connection address'),
  PUNCTUAL_LISTEN_ADDR: text
    .default(DEFAULT_LISTEN_ADDR)
    .describe('Address and port the server listens on'),
  PUNCTUAL_LOG_LEVEL: text.default(DEFAULT_LOG_LEVEL).describe('How much the server logs'),
  PUNCTUAL_MIGRATIONS_PATH: text
    .default('db/migrations')
    .describe('Folder with the database migrations'),
  PUNCTUAL_WORKER: z
    .enum(['true', 'false'])
    .default('true')
    .describe('`false` turns off the background work (deadlines, alerts, pruning) in this process'),
  PUNCTUAL_TIME_ZONE: text
    .refine(validTimeZone, 'an IANA time zone')
    .default('UTC')
    .describe('IANA time zone for the times in alerts of jobs without a zone of their own')
});

/** Where the provider sends the browser back to. */
export const CALLBACK_PATH = '/auth/callback';

/** The required ones together turn sign-in on. */
export const signInSchema = z.object({
  PUNCTUAL_PUBLIC_URL: httpsUrl
    .transform((u) => new URL(u).origin)
    .describe(
      'The address people use, for example `https://jobs.example.com`; used in check-in addresses and in alert links'
    ),
  PUNCTUAL_SESSION_KEY: base64Key.describe(
    'Secret key for the sign-in session: at least 32 random bytes in base64'
  ),
  PUNCTUAL_OIDC_ISSUER: httpsUrl.describe('The OpenID Connect provider'),
  PUNCTUAL_OIDC_CLIENT_ID: text.describe("This app's client id at the provider"),
  PUNCTUAL_OIDC_CLIENT_SECRET: text.describe('The client secret'),
  PUNCTUAL_OIDC_AUTHORIZE_ENDPOINT: httpsUrl.describe('Where the browser is sent to sign in'),
  PUNCTUAL_OIDC_TOKEN_ENDPOINT: httpsUrl.describe('Where the server exchanges the sign-in code'),
  PUNCTUAL_OIDC_JWKS_URI: httpsUrl.describe("The keys that sign the provider's tokens"),
  PUNCTUAL_OIDC_OPERATOR_SUBJECT: text.describe(
    "The provider's id of the one person who may sign in"
  ),
  PUNCTUAL_OIDC_REDIRECT_URI: httpsUrl
    .optional()
    .describe(
      'Optional check: the return address registered at the provider. The server refuses to start when it is not `<public address>/auth/callback`'
    )
});

export const pushSchema = z.object({
  PUNCTUAL_PUSH_URL: httpUrl.describe('Your own push service: the address alerts are posted to'),
  PUNCTUAL_PUSH_TOKEN: text.describe('Bearer token for that address')
});

export const ntfySchema = z.object({
  PUNCTUAL_NTFY_URL: httpUrl
    .refine((u) => /\/[\w-]+\/*$/.test(new URL(u).pathname), 'an address that ends in a topic')
    .describe('ntfy: the address of your topic, for example `https://ntfy.sh/my-jobs`'),
  PUNCTUAL_NTFY_TOKEN: text.optional().describe('ntfy: access token, for a protected topic')
});

export const slackSchema = z.object({
  PUNCTUAL_SLACK_WEBHOOK_URL: httpsUrl.describe('Slack: the address of an incoming webhook')
});

export const discordSchema = z.object({
  PUNCTUAL_DISCORD_WEBHOOK_URL: httpsUrl.describe("Discord: the address of a channel's webhook")
});

export const telegramSchema = z.object({
  PUNCTUAL_TELEGRAM_BOT_TOKEN: text
    .regex(/^\d+:[\w-]+$/, 'a bot token')
    .describe("Telegram: the bot's token from BotFather"),
  PUNCTUAL_TELEGRAM_CHAT_ID: text
    .regex(/^(-?\d+|@\w+)$/, 'a chat id or @channel')
    .describe('Telegram: the chat the bot writes to')
});

export const webhookSchema = z.object({
  PUNCTUAL_WEBHOOK_URL: httpUrl.describe(
    'Any other service: the address signed alerts are posted to'
  ),
  PUNCTUAL_WEBHOOK_SECRET: text
    .regex(/^whsec_[A-Za-z0-9+/]{32,}={0,2}$/, 'whsec_ and at least 24 bytes in base64')
    .describe('The signing secret: `whsec_` and 32 random bytes in base64')
});

/** Checks env against a schema. An empty value means "not set". */
function parse<S extends z.ZodObject>(schema: S, env: Env): z.infer<S> {
  const given = Object.fromEntries(
    Object.keys(schema.shape).flatMap((k) => (env[k] ? [[k, env[k]]] : []))
  );
  const r = schema.safeParse(given);
  if (r.success) return r.data;
  // The setting's name and zod's fixed message, never the value.
  throw new ConfigError(r.error.issues.map((i) => `${String(i.path[0])}: ${i.message}`).join('; '));
}

/** A partial set is an error: sign-in must not be off because one setting was forgotten. */
function loadSignIn(env: Env): SignInConfig | null {
  if (Object.keys(signInSchema.shape).every((k) => !env[k])) return null;
  const s = parse(signInSchema, env);
  const callback = s.PUNCTUAL_PUBLIC_URL + CALLBACK_PATH;
  if (s.PUNCTUAL_OIDC_REDIRECT_URI && s.PUNCTUAL_OIDC_REDIRECT_URI !== callback)
    throw new ConfigError(
      `PUNCTUAL_OIDC_REDIRECT_URI: must be PUNCTUAL_PUBLIC_URL followed by ${CALLBACK_PATH}`
    );
  return {
    publicUrl: s.PUNCTUAL_PUBLIC_URL,
    sessionKey: s.PUNCTUAL_SESSION_KEY,
    issuer: s.PUNCTUAL_OIDC_ISSUER,
    clientId: s.PUNCTUAL_OIDC_CLIENT_ID,
    clientSecret: s.PUNCTUAL_OIDC_CLIENT_SECRET,
    authorizeEndpoint: s.PUNCTUAL_OIDC_AUTHORIZE_ENDPOINT,
    tokenEndpoint: s.PUNCTUAL_OIDC_TOKEN_ENDPOINT,
    jwksUri: s.PUNCTUAL_OIDC_JWKS_URI,
    operatorSubject: s.PUNCTUAL_OIDC_OPERATOR_SUBJECT
  };
}

/** A channel's settings, or null when none of them is set. Half a set is an error. */
function group<S extends z.ZodObject>(schema: S, env: Env): z.infer<S> | null {
  return Object.keys(schema.shape).every((k) => !env[k]) ? null : parse(schema, env);
}

function loadAlerts(env: Env, publicUrl: string | undefined): AlertsConfig | null {
  const push = group(pushSchema, env);
  const ntfy = group(ntfySchema, env);
  const slack = group(slackSchema, env);
  const discord = group(discordSchema, env);
  const telegram = group(telegramSchema, env);
  const webhook = group(webhookSchema, env);
  if (!(push || ntfy || slack || discord || telegram || webhook)) return null;
  if (!publicUrl) throw new ConfigError('PUNCTUAL_PUBLIC_URL: required for alerts');
  return {
    publicUrl,
    push: push && { url: push.PUNCTUAL_PUSH_URL, token: push.PUNCTUAL_PUSH_TOKEN },
    ntfy: ntfy && { url: ntfy.PUNCTUAL_NTFY_URL, token: ntfy.PUNCTUAL_NTFY_TOKEN },
    slack: slack && { url: slack.PUNCTUAL_SLACK_WEBHOOK_URL },
    discord: discord && { url: discord.PUNCTUAL_DISCORD_WEBHOOK_URL },
    telegram: telegram && {
      token: telegram.PUNCTUAL_TELEGRAM_BOT_TOKEN,
      chat: telegram.PUNCTUAL_TELEGRAM_CHAT_ID
    },
    webhook: webhook && {
      url: webhook.PUNCTUAL_WEBHOOK_URL,
      secret: webhook.PUNCTUAL_WEBHOOK_SECRET
    }
  };
}

/** The settings of every channel, in the order the docs show. */
export const alertSchemas = [
  pushSchema,
  ntfySchema,
  slackSchema,
  discordSchema,
  telegramSchema,
  webhookSchema
];
const KNOWN = new Set(
  [baseSchema, signInSchema, ...alertSchemas].flatMap((s) => Object.keys(s.shape))
);

/** Kubernetes adds these to every pod beside a Service called "punctual". */
const SERVICE_LINK = /^PUNCTUAL_(SERVICE_(HOST|PORT)|PORT$|PORT_[0-9]+_(TCP|UDP|SCTP))/;

/** A misspelt setting would otherwise leave its default in force without a word. */
function refuseUnknown(env: Env): void {
  const unknown = Object.keys(env).filter(
    (k) => k.startsWith('PUNCTUAL_') && !KNOWN.has(k) && !SERVICE_LINK.test(k)
  );
  if (unknown.length > 0) throw new ConfigError(`${unknown.sort().join(', ')}: unknown setting`);
}

/** Reads env into a Config. Throws a ConfigError if a setting is missing, invalid or unknown. */
export function loadConfig(env: Env): Config {
  refuseUnknown(env);
  const base = parse(baseSchema, env);
  const signIn = loadSignIn(env);
  return {
    listenAddr: base.PUNCTUAL_LISTEN_ADDR,
    databaseUrl: base.PUNCTUAL_DATABASE_URL,
    migrationsPath: base.PUNCTUAL_MIGRATIONS_PATH,
    logLevel: base.PUNCTUAL_LOG_LEVEL,
    worker: base.PUNCTUAL_WORKER === 'true',
    timeZone: base.PUNCTUAL_TIME_ZONE,
    signIn,
    alerts: loadAlerts(env, signIn?.publicUrl)
  };
}

/**
 * SvelteKit hands over only the names declared in src/env.ts. The process's own variables go
 * with them, so that a misspelt setting is still seen and refused.
 */
export function withProcessEnv(declared: Env, env: Env = process.env): Env {
  return { ...env, ...declared };
}

/** Listen address for server.js, before the SvelteKit init hook loads the whole Config. */
export function readListenAddr(env: Env = process.env): string {
  return env.PUNCTUAL_LISTEN_ADDR || DEFAULT_LISTEN_ADDR;
}

/** Initial log level for log.ts, before initApp applies the whole Config. */
export function readLogLevel(env: Env = process.env): string {
  return env.PUNCTUAL_LOG_LEVEL || DEFAULT_LOG_LEVEL;
}

/** Database URL and migrations directory for scripts/migrate.ts. */
export function readMigrateEnv(env: Env = process.env): { url: string | undefined; dir: string } {
  return {
    url: env.PUNCTUAL_DATABASE_URL || undefined,
    dir: env.PUNCTUAL_MIGRATIONS_PATH || 'db/migrations'
  };
}

/** adapter-node reads the public address from ORIGIN, when build/handler.js loads. */
export function setOrigin(env: Env = process.env): void {
  if (env.PUNCTUAL_PUBLIC_URL) env.ORIGIN ??= env.PUNCTUAL_PUBLIC_URL;
}
