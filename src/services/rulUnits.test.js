import assert from 'node:assert/strict';
import test from 'node:test';

import { formatRul, formatRulMetric, rulBasisLabel } from './rulUnits.js';

test('renders cycle and hour predictions without conversion', () => {
  assert.equal(formatRul({ rulValue: 42, rulUnit: 'cycles' }), '42 cycles');
  assert.equal(formatRul({ rulValue: 80, rulUnit: 'hours' }), '80 h');
  assert.equal(formatRul({ rulValue: 5, rulUnit: 'days' }), 'Unit unavailable');
  assert.equal(formatRul({ rulValue: null, rulUnit: 'mixed' }), 'Mixed units');
});

test('labels metric units and model source explicitly', () => {
  assert.equal(formatRulMetric(22.8, 'cycles'), '22.8 cycles');
  assert.equal(formatRulMetric(11.5, 'hours'), '11.5 h');
  assert.equal(formatRulMetric(11.5, null), '--');
  assert.match(rulBasisLabel('synthetic_demo'), /Synthetic SME demo/);
  assert.match(rulBasisLabel('cmapss_fd001'), /cycle model/);
});
