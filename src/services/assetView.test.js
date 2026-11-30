import assert from 'node:assert/strict';
import test from 'node:test';

import { assetLabel, breadcrumb, deriveAlerts, lineStatus, machineStatus, parseAsset, worstStatus } from './assetView.js';

const machines = [
  { id: 'line1-husker', lineId: 'line1', name: 'Line 1 · Paddy Husker 01', prediction: { state: 'Healthy', rulValue: 241, rulUnit: 'hours' }, recommendation: { priority: 'planned' } },
  { id: 'line2-conveyor', lineId: 'line2', name: 'Line 2 · Conveyor Belt 02',
    prediction: { state: 'Impaired', rulValue: 99, rulUnit: 'hours', degradation: { detected: true, level: 'Impaired', summary: 'Sustained vibration rise since 17:18.' } },
    recommendation: { priority: 'dueSoon' } },
  { id: 'line3-palletize', lineId: 'line3', name: 'Line 3 · Palletizing Robot 03', prediction: { state: 'Uncalibrated', rulValue: 80, rulUnit: 'cycles' }, recommendation: { priority: 'review' } },
];

test('route ids parse into factory, line and machine selections', () => {
  assert.deepEqual(parseAsset('overall'), { kind: 'overall', lineId: null, machineId: null });
  assert.deepEqual(parseAsset('line2'), { kind: 'line', lineId: 'line2', machineId: null });
  assert.deepEqual(parseAsset('line2-conveyor'), { kind: 'machine', lineId: 'line2', machineId: 'line2-conveyor' });
  assert.equal(parseAsset(undefined).kind, 'overall');
});

test('machine and line status come from the prediction state', () => {
  assert.deepEqual(machines.map(machineStatus), ['normal', 'emergency', 'unrated']);
  assert.equal(machineStatus({}), 'offline');
  assert.equal(machineStatus({ prediction: { state: 'No prediction', rulValue: null } }), 'pending');
  assert.equal(lineStatus(machines, 'line2'), 'emergency');
  assert.equal(lineStatus(machines, 'line9'), 'offline');
  assert.equal(worstStatus(['normal', 'unrated', 'warning']), 'warning');
});

test('labels and breadcrumbs use backend names without the line prefix', () => {
  assert.equal(assetLabel('line2-conveyor', machines), 'Conveyor Belt 02');
  assert.equal(assetLabel('overall', machines), 'Factory overview');
  assert.deepEqual(breadcrumb('line2-conveyor', machines).map((c) => c.label), ['Factory', 'Line 2', 'Conveyor Belt 02']);
  assert.deepEqual(breadcrumb('overall', machines).map((c) => c.id), ['overall']);
});

test('alerts are derived only from backend evidence, most severe first', () => {
  const bearings = [{ id: 'b1', name: 'XJTU-SY Bearing1_3', sourceDataset: { bearing: 'Bearing1_3' }, degradationEvidence: { status: 'warning', firstAlarmMinute: 134 } },
    { id: 'b2', name: 'quiet', degradationEvidence: { status: 'no_warning' } }];
  const alerts = deriveAlerts({ machines }, bearings);
  assert.deepEqual(alerts.map((a) => a.id), ['line2-conveyor:degradation', 'line2-conveyor:maintenance', 'b1:warning']);
  assert.match(alerts[1].detail, /synthetic demo model/);
  assert.match(alerts[2].detail, /Laboratory replay · since test-minute 134/);
  assert.deepEqual(deriveAlerts(null), []);
});
