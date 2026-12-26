// SPDX-License-Identifier: AGPL-3.0-or-later

// POST /api/v1/alerts/test: sends a test alert to every channel now, and says whether all took it.

import { randomUUID } from 'node:crypto';
import { messageOf } from '#lib/server/alerts.ts';
import { answer } from '#lib/server/api.ts';
import { rt } from '#lib/server/app.ts';
import { HttpErr } from '#lib/server/httperr.ts';
import { log } from '#lib/server/log.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) =>
  answer(event, async () => {
    const { alerts, config } = rt();
    if (!alerts) throw new HttpErr(409, 'alerts_not_configured', 'no alert channel is set');
    const alert = { id: randomUUID(), kind: 'test' } as const;
    const message = messageOf(alert, config.timeZone, alerts.publicUrl);
    const refused: string[] = [];
    let inner: unknown;
    await Promise.all(
      alerts.channels.map(async (channel) => {
        try {
          await channel.send(message);
        } catch (err) {
          refused.push(channel.name);
          inner = err;
          log.warn({ err, channel: channel.name }, 'test_alert_refused');
        }
      })
    );
    if (refused.length > 0) {
      throw new HttpErr(502, 'alert_not_sent', `not taken by: ${refused.sort().join(', ')}`, {
        inner
      });
    }
    return new Response(null, { status: 204 });
  });
