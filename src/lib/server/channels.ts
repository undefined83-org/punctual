// SPDX-License-Identifier: AGPL-3.0-or-later

// Where alerts go (SPEC.md "Alert channels"). Each set-up channel gets every alert, as its own
// queued job, so one that is down neither holds up nor repeats the others.

import { Webhook } from 'standardwebhooks';
import type { AlertChannel, AlertMessage } from './alerts.ts';
import type { AlertsConfig } from './config.ts';
import { TrustedError } from './safe-err.ts';

const SEND_TIMEOUT_MS = 10_000;
/** The push service refuses longer texts. A job's name alone may have 100 characters. */
const TITLE_MAX = 100;
const BODY_MAX = 500;

/** At most `max` UTF-16 units, never half a character. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

interface Post {
  url: string;
  body: object;
  headers?: Record<string, string>;
}

/** Any answer but 2xx throws, so the queue sends the alert again under the same id. */
function channel(name: string, post: (m: AlertMessage) => Post): AlertChannel {
  return {
    name,
    async send(m, signal) {
      const { url, body, headers } = post(m);
      const timeout = AbortSignal.timeout(SEND_TIMEOUT_MS);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout
      });
      await res.body?.cancel();
      if (!res.ok) throw new TrustedError(`${name}_answered_${res.status}`);
    }
  };
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const lines = (m: AlertMessage) => `${m.title}\n${m.message}\n${m.link}`;

/** Slack reads these three characters as markup. */
const slackText = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** A topic address, split as ntfy's JSON publishing wants it: the server, and the topic in the body. */
function ntfyTopic(address: string): { server: string; topic: string } {
  const url = new URL(address);
  const path = url.pathname.replace(/\/+$/, '');
  const cut = path.lastIndexOf('/');
  return { server: `${url.origin}${path.slice(0, cut)}/`, topic: path.slice(cut + 1) };
}

/** One channel for each group of settings that is set. */
export function channelsOf(c: AlertsConfig): AlertChannel[] {
  const { push, ntfy, slack, discord, telegram, webhook } = c;
  const channels: AlertChannel[] = [];
  if (push)
    channels.push(
      channel('push', (m) => ({
        url: push.url,
        headers: bearer(push.token),
        body: {
          title: clip(m.title, TITLE_MAX),
          body: clip(m.message, BODY_MAX),
          link: m.link,
          idempotencyKey: m.id
        }
      }))
    );
  if (ntfy) {
    const { server, topic } = ntfyTopic(ntfy.url);
    channels.push(
      channel('ntfy', (m) => ({
        url: server,
        headers: ntfy.token ? bearer(ntfy.token) : {},
        body: { topic, title: m.title, message: m.message, click: m.link }
      }))
    );
  }
  if (slack)
    channels.push(
      channel('slack', (m) => ({ url: slack.url, body: { text: slackText(lines(m)) } }))
    );
  if (discord)
    channels.push(
      channel('discord', (m) => ({
        url: discord.url,
        // A job called "@everyone" must not call everyone.
        body: { content: lines(m), allowed_mentions: { parse: [] } }
      }))
    );
  if (telegram)
    channels.push(
      channel('telegram', (m) => ({
        url: `https://api.telegram.org/bot${telegram.token}/sendMessage`,
        body: {
          chat_id: telegram.chat,
          text: lines(m),
          link_preview_options: { is_disabled: true }
        }
      }))
    );
  if (webhook) channels.push(signedWebhook(webhook));
  return channels;
}

/** Signed as standardwebhooks.com describes. `webhook-id` stays the same when an alert is sent again. */
function signedWebhook(c: { url: string; secret: string }): AlertChannel {
  const signer = new Webhook(c.secret);
  return channel('webhook', (m) => {
    const now = new Date();
    const body = {
      type: `alert.${m.kind}`,
      timestamp: now.toISOString(),
      data: { title: m.title, message: m.message, link: m.link }
    };
    return {
      url: c.url,
      body,
      headers: {
        'webhook-id': m.id,
        'webhook-timestamp': String(Math.floor(now.getTime() / 1000)),
        'webhook-signature': signer.sign(m.id, now, JSON.stringify(body))
      }
    };
  });
}
