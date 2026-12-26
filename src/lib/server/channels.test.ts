// SPDX-License-Identifier: AGPL-3.0-or-later

import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { Webhook } from 'standardwebhooks';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { messageOf, type Alert, type AlertMessage } from './alerts.ts';
import { channelsOf } from './channels.ts';
import type { AlertsConfig } from './config.ts';

const ALERT = '3f0e8f6e-5f0a-4c39-9a57-0f4a51d6a001';
const got: { url: string; headers: Headers; raw: string }[] = [];
let status = 200;
const server = setupServer(
  http.post('*', async ({ request }) => {
    got.push({ url: request.url, headers: request.headers, raw: await request.text() });
    return new HttpResponse(null, { status });
  })
);
beforeAll(() => server.listen());
afterAll(() => server.close());
afterEach(() => {
  got.length = 0;
  status = 200;
});

const NONE: AlertsConfig = {
  publicUrl: 'https://p.example',
  push: null,
  ntfy: null,
  slack: null,
  discord: null,
  telegram: null,
  webhook: null
};
const failed = (name: string): AlertMessage => {
  const alert: Alert = {
    id: ALERT,
    jobId: '3f0e8f6e-5f0a-4c39-9a57-0f4a51d6a002',
    name,
    zone: 'UTC',
    kind: 'failed',
    at: '2026-12-23T01:30:00.000Z',
    exitCode: 2
  };
  return messageOf(alert, 'UTC', NONE.publicUrl);
};
const link = 'https://p.example/?job=3f0e8f6e-5f0a-4c39-9a57-0f4a51d6a002';
const text = `failed\nIt ended with exit code 2 on Wed 23 Dec, 01:30 UTC.\n${link}`;

/** Sends one alert through the only channel these settings make. */
async function sent(config: Partial<AlertsConfig>, message = failed('Backup')) {
  const [channel, ...others] = channelsOf({ ...NONE, ...config });
  expect(others).toEqual([]);
  await channel.send(message);
  expect(got).toHaveLength(1);
  return { ...got[0], body: JSON.parse(got[0].raw) as unknown };
}

it('keeps a long name inside the push service limit, without half a character', async () => {
  const r = await sent(
    { push: { url: 'https://push.example/send', token: 'secret' } },
    failed(`${'x'.repeat(98)}🙂`)
  );
  expect(r.url).toBe('https://push.example/send');
  expect(r.headers.get('authorization')).toBe('Bearer secret');
  expect(r.body).toEqual({
    title: `${'x'.repeat(98)}…`,
    body: 'It ended with exit code 2 on Wed 23 Dec, 01:30 UTC.',
    link,
    idempotencyKey: ALERT
  });
});

it('publishes to an ntfy topic, also under a path and with a token', async () => {
  const r = await sent({ ntfy: { url: 'https://home.example/ntfy/jobs/', token: 'tk' } });
  expect(r.url).toBe('https://home.example/ntfy/');
  expect(r.headers.get('authorization')).toBe('Bearer tk');
  expect(r.body).toMatchObject({ topic: 'jobs', title: 'Backup failed', click: link });
  got.length = 0;
  const open = await sent({ ntfy: { url: 'https://ntfy.sh/jobs' } });
  expect([open.url, open.headers.get('authorization')]).toEqual(['https://ntfy.sh/', null]);
});

it('writes to Slack without letting a name add markup', async () => {
  const r = await sent(
    { slack: { url: 'https://hooks.slack.example/T/B' } },
    failed('<!channel> & co')
  );
  expect(r.body).toEqual({ text: `&lt;!channel&gt; &amp; co ${text}` });
});

it('writes to Discord without calling anyone', async () => {
  const r = await sent({ discord: { url: 'https://discord.example/hook' } }, failed('@everyone'));
  expect(r.body).toEqual({ content: `@everyone ${text}`, allowed_mentions: { parse: [] } });
});

it('writes to a Telegram chat', async () => {
  const r = await sent({ telegram: { token: '1:abc', chat: '-100' } });
  expect(r.url).toBe('https://api.telegram.org/bot1:abc/sendMessage');
  expect(r.body).toMatchObject({ chat_id: '-100', text: `Backup ${text}` });
});

it('signs a webhook the way receivers verify it', async () => {
  const secret = `whsec_${Buffer.alloc(32, 7).toString('base64')}`;
  const r = await sent({ webhook: { url: 'https://hooks.example/in', secret } });
  expect(new Webhook(secret).verify(r.raw, Object.fromEntries(r.headers))).toMatchObject({
    type: 'alert.failed',
    data: { title: 'Backup failed', link }
  });
  expect(r.headers.get('webhook-id')).toBe(ALERT);
});

it('throws on every answer that is not a success, so the queue tries again', async () => {
  const [push, slack] = channelsOf({
    ...NONE,
    push: { url: 'https://push.example', token: 't' },
    slack: { url: 'https://slack.example' }
  });
  for (status of [400, 401, 409, 429, 503]) {
    await expect(push.send(failed('x'))).rejects.toThrow(`push_answered_${status}`);
    await expect(slack.send(failed('x'))).rejects.toThrow(`slack_answered_${status}`);
  }
});
