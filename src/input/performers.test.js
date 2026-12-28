import assert from 'node:assert/strict';
import test from 'node:test';

import { toBabepediaUrl } from './performers.js';

test('preserves hyphens in Babepedia URLs', () => {
  assert.equal(
    toBabepediaUrl('Carmen-Rae', 'https://www.babepedia.com'),
    'https://www.babepedia.com/babe/Carmen-Rae',
  );
});

test('uses underscores for other separator characters', () => {
  assert.equal(
    toBabepediaUrl('Carmen Rae', 'https://www.babepedia.com'),
    'https://www.babepedia.com/babe/Carmen_Rae',
  );
});
