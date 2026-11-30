import assert from 'node:assert/strict';
import test from 'node:test';
import { telemetryTrend } from './briefing.js';

test('trend compares first and last readings and needs enough data', () => {
  assert.deepEqual(telemetryTrend(Array.from({ length: 19 }, () => ({ temp: 40 }))), []);
  const rows = Array.from({ length: 30 }, (_, i) => ({ temp: i < 10 ? 40 : 44, vibration: 0.5, load: null }));
  const trend = telemetryTrend(rows);
  const temp = trend.find((t) => t.key === 'temp');
  assert.equal(temp.change, 4);
  assert.equal(temp.pct, 10);
  assert.equal(trend.find((t) => t.key === 'vibration').change, 0);
  assert.equal(trend.find((t) => t.key === 'load'), undefined); // missing channel is omitted, not invented
});
