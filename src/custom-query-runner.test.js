import assert from 'node:assert/strict';
import test from 'node:test';

import { formatTable, parseNamedQueries, validateSelectOnly } from './custom-query-runner.js';

test('parses named query blocks', () => {
  const queries = parseNamedQueries(`
-- name: pornstar_names
-- description: Sorted names
SELECT "Name" FROM public."Performers";

-- name: categories
SELECT "Category" FROM public."Performers";
`);

  assert.deepEqual(
    queries.map(({ name, description }) => ({ name, description })),
    [
      { name: 'pornstar_names', description: 'Sorted names' },
      { name: 'categories', description: '' },
    ],
  );
});

test('accepts SELECT and WITH SELECT queries', () => {
  assert.doesNotThrow(() => validateSelectOnly('SELECT "Name" FROM public."Performers";'));
  assert.doesNotThrow(() =>
    validateSelectOnly(
      'WITH names AS (SELECT "Name" FROM public."Performers") SELECT * FROM names;',
    ),
  );
});

test('rejects write queries', () => {
  assert.throws(() => validateSelectOnly('DELETE FROM public."Performers";'), /Only SELECT/);
});

test('formats result tables', () => {
  const table = formatTable(
    [{ Name: 'Carmen Rae', Age: null }],
    [{ name: 'Name' }, { name: 'Age' }],
  );
  assert.match(table, /Name\s+\| Age/);
  assert.match(table, /Carmen Rae.*\| NULL/);
});
