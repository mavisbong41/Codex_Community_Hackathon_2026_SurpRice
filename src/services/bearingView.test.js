import assert from 'node:assert/strict';
import test from 'node:test';

import { bearingRulText, calibrationText, historySeries, isLive, sensorRows, sourceLabel, statusLabel } from './bearingView.js';

test('data sources are labelled distinctly and replay is never live', () => {
  assert.match(sourceLabel('real_measured_historical_replay'), /historical replay/);
  assert.match(sourceLabel('synthetic_demo'), /Synthetic/);
  assert.match(sourceLabel('cmapss_fd001'), /simulated benchmark/);
  assert.equal(isLive('real_measured_historical_replay'), false);
  assert.equal(isLive('live_sensor'), true);
  assert.equal(sourceLabel('other'), 'Unknown data source');
});

test('unmeasured channels are shown as unavailable, never filled in', () => {
  const rows = sensorRows({
    measured: { vibration_horizontal: { unit: 'g', samplingHz: 25600, samplesPerRecord: 32768 } },
    unavailable: ['temp', 'energy'],
  });
  assert.deepEqual(rows.map(r => [r.key, r.available]), [['vibration_horizontal', true], ['temp', false], ['energy', false]]);
  assert.match(rows[0].detail, /g · 25.6 kHz · 32768 samples/);
  assert.match(rows[1].detail, /Unavailable/);
  assert.deepEqual(sensorRows(undefined), []);
});

test('RUL text keeps test-minutes and reports non-ok statuses', () => {
  assert.equal(bearingRulText({ status: 'ok', rulValue: 42, rulUnit: 'accelerated_test_minutes' }), '42 test-minutes');
  assert.equal(bearingRulText({ status: 'ok', rulValue: 42, rulUnit: 'hours' }), 'Unit not supported');
  assert.equal(bearingRulText({ status: 'insufficient_data' }), 'Insufficient data');
  assert.equal(bearingRulText(null), 'No estimate yet');
  assert.equal(statusLabel('unsupported'), 'Unsupported operating condition');
});

test('calibration and history helpers', () => {
  assert.match(calibrationText({ factoryCalibrated: false }), /not calibrated to factory/);
  assert.deepEqual(historySeries([{ elapsedMinutes: 0, hRmsRatio: null, vRmsRatio: null },
    { elapsedMinutes: 10, hRmsRatio: 1.2, vRmsRatio: 0.9 }]), [{ minute: 10, horizontal: 1.2, vertical: 0.9 }]);
});
