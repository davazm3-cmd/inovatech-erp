import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCurrency } from '../apps/web/src/lib/format.js';

test('formatCurrency: un dato faltante es «—», no $0.00; el cero real sí es $0.00', () => {
  for (const faltante of [null, undefined, '']) assert.equal(formatCurrency(faltante), '—');
  assert.equal(formatCurrency(0), '$0.00');
  assert.equal(formatCurrency('0'), '$0.00');
  assert.equal(formatCurrency('1234.5'), '$1,234.50');
});
