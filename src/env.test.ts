// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';
import { alertSchemas, baseSchema, signInSchema } from '#lib/server/config.ts';
import { variables } from './env.ts';

it('declares every variable the server config reads', () => {
  const read = [baseSchema, signInSchema, ...alertSchemas].flatMap((s) => Object.keys(s.shape));
  expect(Object.keys(variables).sort()).toEqual(['REVISION', ...read].sort());
});
