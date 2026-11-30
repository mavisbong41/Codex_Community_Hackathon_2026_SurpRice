import assert from 'node:assert/strict';
import test from 'node:test';

import {
  actionsToCsv, countCritical, dateLabel, healthLabel, historyEventLabel, historyFor, plannedFor,
  scheduleMode, todayIso, visibleMachines,
} from './maintenanceView.js';

const machines = [
  { id: 'line1-husker', lineId: 'line1', recommendation: { priority: 'planned', canSchedule: true } },
  { id: 'line1-milling', lineId: 'line1', recommendation: { priority: 'critical', canSchedule: true } },
  { id: 'line2-conveyor', lineId: 'line2', recommendation: { priority: 'review', canSchedule: false } },
  { id: 'line2-husker', lineId: 'line2', recommendation: { priority: 'dueSoon', canSchedule: true } },
];

const actions = [
  { id: 'a2', machineId: 'line1-milling', status: 'planned', scheduledFor: '2026-12-05' },
  { id: 'a1', machineId: 'line1-milling', status: 'completed', scheduledFor: '2026-11-01' },
];

test('views filter by line and order machines by maintenance urgency', () => {
  assert.deepEqual(visibleMachines(machines, 'overall').map(m => m.id), ['line1-milling', 'line2-husker', 'line2-conveyor', 'line1-husker']);
  assert.deepEqual(visibleMachines(machines, 'line1').map(m => m.id), ['line1-milling', 'line1-husker']);
  assert.deepEqual(visibleMachines(machines, 'line9'), []);
  assert.deepEqual(visibleMachines(undefined, 'overall'), []);
  assert.equal(countCritical(machines), 1);
});

test('planned action and history are derived from persisted actions only', () => {
  assert.equal(plannedFor(actions, 'line1-milling').id, 'a2');
  assert.equal(plannedFor(actions, 'line1-husker'), undefined);
  assert.equal(historyFor(actions, 'line1-milling').length, 2);
  assert.deepEqual(historyFor([], 'line1-milling'), []);
});

test('cycle-based or unavailable predictions only offer manual review', () => {
  assert.equal(scheduleMode(machines[0], undefined), 'schedule');
  assert.equal(scheduleMode(machines[2], undefined), 'review');
  assert.equal(scheduleMode({ recommendation: { canSchedule: false } }, actions[0]), 'reschedule');
  assert.equal(scheduleMode(undefined, undefined), 'review');
});

test('dates and lifecycle events render without timezone shifts', () => {
  assert.equal(dateLabel(null), 'Not scheduled');
  assert.equal(dateLabel('2026-12-05'), '05 Dec 2026');
  assert.equal(dateLabel('not-a-date'), 'Invalid date');
  assert.equal(todayIso(new Date(2026, 0, 7, 23, 30)), '2026-01-07');
  assert.equal(historyEventLabel({ type: 'scheduled', at: 'T1', scheduledFor: '2026-12-05' }), 'T1: scheduled for 2026-12-05');
  assert.equal(historyEventLabel({ type: 'rescheduled', at: 'T2', from: '2026-12-05', to: '2026-12-07' }), 'T2: rescheduled from 2026-12-05 to 2026-12-07');
  assert.equal(historyEventLabel({ type: 'completed', at: 'T3', note: 'ok', by: { label: 'op@example.test' } }), 'T3: completed · ok · by op@example.test');
  assert.equal(historyEventLabel({ type: 'completed', at: 'T3', note: 'Bearing replaced' }), 'T3: completed · Bearing replaced');
});

test('health label combines prediction state with assessment score', () => {
  assert.equal(healthLabel({ prediction: { state: 'Watch', healthScore: 81 }, health: { status: 'warning', healthScore: 81 } }), 'Watch · 81/100');
  assert.equal(healthLabel({ prediction: { state: 'Uncalibrated', healthScore: null }, health: { healthScore: null } }), 'Uncalibrated · score N/A');
  assert.equal(healthLabel({}), 'Unavailable · score N/A');
});

test('CSV export keeps RUL unit and basis and escapes quotes', () => {
  const csv = actionsToCsv([{ id: 'a1', action: 'Replace "main" belt', rulValue: 120, rulUnit: 'hours', rulBasis: 'synthetic_demo' }]);
  const [header, row] = csv.split('\r\n');
  assert.ok(header.includes('rulUnit') && header.includes('rulBasis'));
  assert.ok(row.includes('"Replace ""main"" belt"'));
  assert.ok(row.includes('"hours"') && row.includes('"synthetic_demo"'));
});

test('actionsToCsv neutralises spreadsheet formulas in text but keeps numbers', () => {
  const csv = actionsToCsv([{ id: 'a2', action: '=HYPERLINK("http://x")', rulValue: -5, rulUnit: '@unit' }]);
  const row = csv.split('\r\n')[1];
  assert.ok(row.includes(`"'=HYPERLINK(""http://x"")"`));
  assert.ok(row.includes('"-5"'));
  assert.ok(row.includes(`"'@unit"`));
});
