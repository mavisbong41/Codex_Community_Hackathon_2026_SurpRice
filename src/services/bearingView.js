// Display helpers for real measured bearing assets (XJTU-SY historical replay).
// Nothing here converts accelerated-test minutes to factory hours or invents unmeasured channels.

export const SOURCE_LABELS = {
  synthetic_demo: 'Synthetic demonstration data',
  cmapss_fd001: 'NASA CMAPSS simulated benchmark data',
  real_measured_historical_replay: 'Real measured laboratory data — historical replay',
  live_sensor: 'Live equipment telemetry',
};

export const CHANNEL_LABELS = {
  vibration_horizontal: 'Vibration, horizontal',
  vibration_vertical: 'Vibration, vertical',
  temp: 'Temperature',
  load: 'Load',
  speed: 'Speed',
  energy: 'Energy',
};

export function sourceLabel(source) {
  return SOURCE_LABELS[source] || 'Unknown data source';
}

export function isLive(source) {
  return source === 'live_sensor';
}

export function sensorRows(sensors) {
  const measured = Object.entries(sensors?.measured || {}).map(([key, info]) => ({
    key, label: CHANNEL_LABELS[key] || key, available: true,
    detail: `${info.unit} · ${(info.samplingHz / 1000).toFixed(1)} kHz · ${info.samplesPerRecord} samples per recording`,
  }));
  const unavailable = (sensors?.unavailable || []).map(key => ({
    key, label: CHANNEL_LABELS[key] || key, available: false, detail: 'Unavailable — not measured in this dataset',
  }));
  return [...measured, ...unavailable];
}

export function bearingRulText(prediction) {
  if (!prediction) return 'No estimate yet';
  if (prediction.status !== 'ok') return statusLabel(prediction.status);
  if (prediction.rulUnit !== 'accelerated_test_minutes') return 'Unit not supported';
  return `${prediction.rulValue} test-minutes`;
}

export function statusLabel(status) {
  return {
    ok: 'Estimate available',
    insufficient_data: 'Insufficient data',
    unsupported: 'Unsupported operating condition',
    model_unavailable: 'Model not installed',
  }[status] || 'Unknown status';
}

export function calibrationText(calibration) {
  if (!calibration) return 'Calibration unknown';
  if (calibration.factoryCalibrated) return 'Calibrated for factory operation';
  return 'Laboratory test rig only — not calibrated to factory operation';
}

export function historySeries(history) {
  return (history || [])
    .filter(point => point.hRmsRatio != null && point.vRmsRatio != null)
    .map(point => ({ minute: point.elapsedMinutes, horizontal: point.hRmsRatio, vertical: point.vRmsRatio }));
}

export function warningLabel(evidence) {
  return {
    warning: 'Provisional vibration warning',
    no_warning: 'No vibration warning',
    insufficient_data: 'Insufficient data for a baseline',
    detector_unavailable: 'Warning detector not installed',
  }[evidence?.status] || 'Not assessed';
}

export function warningTone(evidence) {
  if (evidence?.status === 'warning') return 'warning';
  if (evidence?.status === 'no_warning') return 'ok';
  return 'neutral';
}

export function heldOutText(evaluation) {
  const lobo = evaluation?.leaveOneBearingOut;
  if (!lobo) return 'No held-out evaluation available.';
  const warned = lobo.bearings - lobo.missed;
  return `Held-out on ${lobo.bearings} laboratory bearings (leave-one-bearing-out): warned before failure on ${warned}, `
    + `missed ${lobo.missed}, ${lobo.premature} first alerts in the first half of life (premature proxy); `
    + `median lead ${lobo.medianLeadMinutes} test-minutes (range ${lobo.leadMinutesRange?.join('–')}).`;
}

export function thresholdLine(evidence) {
  const config = evidence?.config;
  return config && (config.kind === 'threshold' || config.kind === 'rolling') ? config.T : null;
}
