// SPDX-License-Identifier: AGPL-3.0-or-later

// `pnpm generate`: writes openapi.json and the settings tables in the docs.
// scripts/generated.test.ts fails when either is out of date.

import { readFileSync, writeFileSync } from 'node:fs';
import { format } from 'prettier';
import { openapi } from './openapi.ts';
import { withTables } from './settings-table.ts';

const at = (path: string) => new URL(`../${path}`, import.meta.url);
const page = at('docs/src/content/docs/operations/configuration.md');

const text = await format(JSON.stringify(openapi()), { parser: 'json', printWidth: 100 });
writeFileSync(at('openapi.json'), text);
writeFileSync(page, withTables(readFileSync(page, 'utf8')));
