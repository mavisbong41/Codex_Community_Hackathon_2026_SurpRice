// Display helpers for the backend's sensor degradation assessment (robust_cusum_v1).
// The assessment is independent of the RUL unit: it never converts cycles to hours.

export function degradationLevel(degradation) {
  if (!degradation) return 'Not assessed';
  if (degradation.status === 'insufficient_data') return 'Insufficient data';
  return degradation.level || 'Not assessed';
}

export function degradationTone(degradation) {
  const level = degradation?.level;
  if (level === 'Impaired') return 'danger';
  if (level === 'Watch') return 'warning';
  if (level === 'Healthy') return 'success';
  return 'neutral';
}

export function degradationText(degradation) {
  if (!degradation) return 'Degradation not assessed for this prediction.';
  if (degradation.status === 'insufficient_data') return 'Not enough valid telemetry to assess degradation.';
  if (!degradation.detected) return 'No sustained rise in vibration or temperature.';
  return degradation.summary || `Sustained rise since ${degradation.onset}.`;
}

export function changePointText(prediction) {
  const degradation = prediction?.degradation;
  if (degradation?.detected) return `Degradation onset ${degradation.onset}, detected ${degradation.detectedAt}`;
  if (degradation) return degradation.status === 'insufficient_data' ? 'Not enough data for change-point detection' : 'No change-point detected';
  return prediction?.changePoint && prediction.changePoint !== 'None' ? `Change-point at ${prediction.changePoint} (legacy record)` : 'No change-point detected';
}
