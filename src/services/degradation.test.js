import assert from 'node:assert/strict';
import test from 'node:test';

import { changePointText, degradationLevel, degradationText, degradationTone } from './degradation.js';

const impaired = { status: 'degrading', level: 'Impaired', detected: true, onset: '17:03', detectedAt: '17:12', summary: 'Sustained vibration rise since 17:03 (+0.41 mm/s vs baseline).' };
const stable = { status: 'stable', level: 'Healthy', detected: false, onset: 'None' };
const unknown = { status: 'insufficient_data', level: 'Unknown', detected: false, onset: 'None' };

test('degradation level and tone follow the backend assessment', () => {
  assert.equal(degradationLevel(impaired), 'Impaired');
  assert.equal(degradationTone(impaired), 'danger');
  assert.equal(degradationTone({ level: 'Watch' }), 'warning');
  assert.equal(degradationLevel(stable), 'Healthy');
  assert.equal(degradationTone(stable), 'success');
  assert.equal(degradationLevel(unknown), 'Insufficient data');
  assert.equal(degradationTone(unknown), 'neutral');
  assert.equal(degradationLevel(null), 'Not assessed');
});

test('degradation text explains stable, missing and detected cases', () => {
  assert.match(degradationText(impaired), /since 17:03/);
  assert.match(degradationText(stable), /No sustained rise/);
  assert.match(degradationText(unknown), /Not enough valid telemetry/);
  assert.match(degradationText(undefined), /not assessed/);
});

test('change-point text uses onset and detection time, and marks legacy records', () => {
  assert.equal(changePointText({ degradation: impaired }), 'Degradation onset 17:03, detected 17:12');
  assert.equal(changePointText({ degradation: stable }), 'No change-point detected');
  assert.equal(changePointText({ degradation: unknown }), 'Not enough data for change-point detection');
  assert.equal(changePointText({ changePoint: '09:41' }), 'Change-point at 09:41 (legacy record)');
  assert.equal(changePointText({ changePoint: 'None' }), 'No change-point detected');
});
