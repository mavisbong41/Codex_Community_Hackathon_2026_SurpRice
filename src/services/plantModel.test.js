import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_ASSUMPTIONS, baseline, investment, isDefault, mergeAssumptions, productionPlan } from './plantModel.js';

const a = mergeAssumptions(null);

test('stored assumptions merge over defaults and ignore junk', () => {
  const merged = mergeAssumptions({ plant: { oeePct: '75', shiftsPerDay: 'x' }, lines: { line2: { operators: 5 } } });
  assert.equal(merged.plant.oeePct, 75);
  assert.equal(merged.plant.shiftsPerDay, DEFAULT_ASSUMPTIONS.plant.shiftsPerDay);
  assert.equal(merged.lines.line2.operators, 5);
  assert.equal(merged.machines.husker.price, 28000);
  assert.equal(isDefault(null), true);
  assert.equal(isDefault(merged), false);
});

test('plant baseline sums the lines; a line gets its share of profit', () => {
  const plant = baseline(a);
  assert.equal(plant.throughputKgH, 3890 + 3720 + 3760);
  assert.equal(plant.operators, 18);
  assert.equal(plant.powerKw, 1365);
  // 11,370 kg/h x 80% x 8 h x 2 shifts x 26 days
  assert.equal(Math.round(plant.monthlyOutputT), Math.round(11370 * 0.8 * 416 / 1000));
  const l1 = baseline(a, 'line1');
  assert.equal(Math.round(l1.monthlyOperatingProfit), Math.round(45000 * 3890 / 11370));
});

test('investment: capex, gain, payback and power headroom', () => {
  const r = investment(a, 'palletize', 2, 'line1');
  assert.equal(r.capex, 124000);
  assert.equal(r.monthlyGain, 14200);
  assert.equal(r.paybackMonths, 124000 / 14200);
  assert.equal(r.after.operators, 2);
  assert.equal(r.power.plantAfterKw, 1365 + 140);
  assert.equal(r.power.ok, true);
  const tight = investment(mergeAssumptions({ plant: { electricalCapacityKw: 1400 } }), 'milling', 1);
  assert.equal(tight.power.ok, false);
  const loss = investment(mergeAssumptions({ machines: { conveyor: { profitPerMonth: 0 } } }), 'conveyor', 1);
  assert.equal(loss.paybackMonths, null);
});

test('production plan: hours, days, paddy and cost follow from the inputs', () => {
  const p = productionPlan(a, { targetKg: 100000, lineIds: ['line1'], shiftsPerDay: 1, deadlineDays: 3 });
  const effective = 3890 * 0.8;
  assert.equal(p.effectiveKgH, effective);
  assert.equal(p.runHours, 100000 / effective);
  assert.equal(p.days, Math.ceil(100000 / effective / 8));
  assert.equal(Math.round(p.paddyKg), Math.round(100000 / 0.65));
  assert.equal(p.totalCost, p.operatorHours * 12 + p.energyKwh * 0.45);
  assert.equal(p.meetsDeadline, p.days <= 3);
  assert.equal(productionPlan(a, { targetKg: 0, lineIds: ['line1'], shiftsPerDay: 1 }), null);
  assert.equal(productionPlan(a, { targetKg: 10, lineIds: [], shiftsPerDay: 1 }), null);
});
