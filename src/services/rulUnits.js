export function formatRul(prediction) {
  if (!prediction || prediction.rulValue == null) {
    return prediction?.rulUnit === 'mixed' ? 'Mixed units' : 'Unavailable';
  }
  if (prediction.rulUnit === 'cycles') return `${prediction.rulValue} cycles`;
  if (prediction.rulUnit === 'hours') return `${prediction.rulValue} h`;
  return 'Unit unavailable';
}

export function isHourBasedRul(prediction) {
  return prediction?.rulUnit === 'hours' && Number.isFinite(prediction.rulValue);
}

export function formatRulMetric(value, unit) {
  if (value == null || !['hours', 'cycles'].includes(unit)) return '--';
  return `${value} ${unit === 'hours' ? 'h' : 'cycles'}`;
}

export function rulBasisLabel(basis) {
  if (basis === 'cmapss_fd001') return 'CMAPSS FD001 · cycle model';
  if (basis === 'synthetic_demo') return 'Synthetic SME demo · hour model';
  if (basis === 'heuristic_demo') return 'Heuristic demo · hour estimate';
  if (basis === 'legacy_hours') return 'Legacy hour record';
  if (basis === 'mock_demo') return 'Static visual demo · hours';
  return 'Mixed or unavailable model basis';
}
