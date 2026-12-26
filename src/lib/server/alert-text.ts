// SPDX-License-Identifier: AGPL-3.0-or-later

// The words of an alert. They leave without a request, so the locale is named here.

import { m } from '../paraglide/messages.js';
import { baseLocale } from '../paraglide/runtime.js';
import type { Alert } from './alerts.ts';

const locale = baseLocale;

/** "Wed 23 Dec, 03:00" in the zone; the zone is named, because the phone may be elsewhere. */
function moment(iso: string, zone: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: zone,
    timeZoneName: 'short'
  }).format(new Date(iso));
}

export function alertText(a: Alert, fallbackZone: string): { title: string; message: string } {
  const o = { locale } as const;
  switch (a.kind) {
    case 'missed':
      return {
        title: m.alert_missed_title({ name: a.name }, o),
        message: m.alert_missed_text(
          {
            due: moment(a.dueAt, a.zone ?? fallbackZone),
            minutes: Math.round(a.graceSeconds / 60)
          },
          o
        )
      };
    case 'failed': {
      const at = moment(a.at, a.zone ?? fallbackZone);
      return {
        title: m.alert_failed_title({ name: a.name }, o),
        message:
          a.exitCode === null
            ? m.alert_failed_text({ at }, o)
            : m.alert_failed_code_text({ at, code: String(a.exitCode) }, o)
      };
    }
    case 'recovered':
      return {
        title: m.alert_recovered_title({ name: a.name }, o),
        message: m.alert_recovered_text({ at: moment(a.at, a.zone ?? fallbackZone) }, o)
      };
    case 'outage':
      return {
        title: m.alert_outage_title({}, o),
        message: m.alert_outage_text(
          { from: moment(a.from, fallbackZone), to: moment(a.to, fallbackZone), count: a.jobs },
          o
        )
      };
    case 'test':
      return { title: m.alert_test_title({}, o), message: m.alert_test_text({}, o) };
  }
}
