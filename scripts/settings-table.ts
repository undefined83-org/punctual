// SPDX-License-Identifier: AGPL-3.0-or-later

// The settings tables in the docs, built from the schemas that read the settings.

import type { z } from 'zod';
import { alertSchemas, baseSchema, signInSchema } from '../src/lib/server/config.ts';

const GROUPS: [title: string, intro: string, ...schemas: z.ZodObject[]][] = [
  ['Server', '', baseSchema],
  [
    'Sign-in',
    'Set all the required ones, or none. Without them the API answers `401`.',
    signInSchema
  ],
  ['Alerts', 'Set as many channels as you like. Without any, alerts are off.', ...alertSchemas]
];

function row(name: string, field: z.ZodType): string {
  const missing = field.safeParse(undefined);
  const fallback =
    missing.success && missing.data !== undefined ? `\`${String(missing.data)}\`` : '';
  return `| \`${name}\` | ${field.description ?? ''} | ${fallback} |`;
}

export const settingsTables = () =>
  GROUPS.map(([title, intro, ...schemas]) =>
    [
      `## ${title}`,
      '',
      ...(intro ? [intro, ''] : []),
      '| Variable | Purpose | Default |',
      '|---|---|---|',
      ...schemas.flatMap((schema) =>
        Object.entries(schema.shape).map(([name, field]) => row(name, field as z.ZodType))
      )
    ].join('\n')
  ).join('\n\n');

/** The page with its tables replaced. */
export function withTables(page: string): string {
  const parts = /^([\s\S]*<!-- settings:start[^\n]*\n)[\s\S]*(<!-- settings:end -->[\s\S]*)$/.exec(
    page
  );
  if (!parts) throw new Error('the page has no settings markers');
  return `${parts[1]}\n${settingsTables()}\n\n${parts[2]}`;
}
