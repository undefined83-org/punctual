// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { isNoTransaction, splitStatements } from './migrate.ts';

describe('migration no-transaction helpers', () => {
  it('detects the -- no-transaction header only on the first line', () => {
    expect(isNoTransaction('-- no-transaction\nCREATE INDEX CONCURRENTLY ...;')).toBe(true);
    expect(isNoTransaction('-- comment\n-- no-transaction\nCREATE INDEX ...;')).toBe(false);
    expect(isNoTransaction('CREATE TABLE x (id INT);')).toBe(false);
  });

  it('splits statements cleanly and strips line comments', () => {
    const sql = `-- no-transaction
-- leading comment
-- squawk-ignore ban-concurrent-index-creation-in-transaction -- reason
CREATE INDEX CONCURRENTLY IF NOT EXISTS a_idx
    ON a (col) WHERE col IS NOT NULL;
-- another comment
CREATE INDEX CONCURRENTLY IF NOT EXISTS b_idx ON b (x, y);
`;
    expect(splitStatements(sql)).toEqual([
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS a_idx\n    ON a (col) WHERE col IS NOT NULL',
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS b_idx ON b (x, y)'
    ]);
  });
});
