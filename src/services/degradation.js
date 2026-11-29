// Display helpers for the backend's sensor degradation assessment (robust_cusum_v1/v2).
// The assessment is independent of the RUL unit: it never converts cycles to hours.

export function degradationLevel(degradation) {
  if (!degradation) return 'Not assessed';
  if (degradation.status === 'insufficient_data') return 'Insufficient data';
  if (degradation.status === 'unverified') return 'Unverified (no healthy reference)';
  if (degradation.status === 'uncertain_baseline') return 'Uncertain baseline';
  return degradation.level || 'Not assessed';
}

export function degradationTone(degradation) {
  const level = degradation?.level;
  if (level === 'Impaired') return 'danger';
  if (level === 'Watch' || level === 'Uncertain') return 'warning';
  if (level === 'Healthy') return 'success';
  return 'neutral';
}

export function degradationText(degradation) {
  if (!degradation) return 'Degradation not assessed for this prediction.';
  if (degradation.status === 'insufficient_data') return 'Not enough valid telemetry to assess degradation.';
  if (degradation.summary) return degradation.summary;
  if (!degradation.detected) return 'No sustained rise in vibration or temperature.';
  return `Sustained rise since ${degradation.onset}.`;
}

export function baselineText(degradation) {
  if (!degradation?.baselineSource) return '';
  return degradation.baselineSource === 'machine_reference'
    ? 'Compared with this machine\'s calibrated healthy reference.'
    : 'Compared with the start of the telemetry window (no calibrated healthy reference).';
}

export function changePointText(prediction) {
  const degradation = prediction?.degradation;
  if (degradation?.detected) return `Degradation onset ${degradation.onset}, detected ${degradation.detectedAt}`;
  if (degradation) {
    if (degradation.status === 'insufficient_data') return 'Not enough data for change-point detection';
    if (degradation.status === 'unverified' || degradation.status === 'uncertain_baseline') {
      return 'No change-point within the window; earlier degradation not ruled out';
    }
    return 'No change-point detected';
  }
  return prediction?.changePoint && prediction.changePoint !== 'None' ? `Change-point at ${prediction.changePoint} (legacy record)` : 'No change-point detected';
}
