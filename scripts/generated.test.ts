// SPDX-License-Identifier: AGPL-3.0-or-later

import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { baseSchema, pushSchema, signInSchema } from '../src/lib/server/config.ts';
import { SESSION_COOKIE } from '../src/lib/server/sign-in.ts';
import { openapi, paths } from './openapi.ts';
import { withTables } from './settings-table.ts';

const ROUTES = 'src/routes';

it('openapi.json is current (run `pnpm generate`)', () => {
  const written: unknown = JSON.parse(readFileSync('openapi.json', 'utf8'));
  expect(written).toEqual(JSON.parse(JSON.stringify(openapi())));
  expect(openapi().components.securitySchemes.session.name).toBe(SESSION_COOKIE);
});

it('describes every /api/v1 route and method that exists, and no other', () => {
  const served = globSync(`${ROUTES}/api/v1/**/+server.ts`).flatMap((file) => {
    const path = file
      .slice(ROUTES.length)
      .replace('/+server.ts', '')
      .replace(/\[(\w+)\]/g, '{$1}');
    const methods = readFileSync(file, 'utf8').matchAll(
      /^export const (GET|POST|PATCH|PUT|DELETE)\b/gm
    );
    return [...methods].map((m) => `${m[1]} ${path}`);
  });
  const described = Object.entries(paths).flatMap(([path, operations]) =>
    Object.keys(operations).map((method) => `${method.toUpperCase()} ${path}`)
  );
  expect(served.length).toBeGreaterThan(0);
  expect(described.sort()).toEqual(served.sort());
});

it('the settings page is current, and every setting has a purpose', () => {
  const page = readFileSync('docs/src/content/docs/operations/configuration.md', 'utf8');
  expect(page).toBe(withTables(page));
  for (const schema of [baseSchema, signInSchema, pushSchema]) {
    for (const [name, field] of Object.entries(schema.shape)) {
      expect(field.description, name).toBeTruthy();
    }
  }
});
