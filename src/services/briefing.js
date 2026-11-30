// Values for the rule-based asset briefing, computed only from telemetry the API returned.
export const BRIEFING_CHANNELS = [['temp', 'Temperature', '°C'], ['vibration', 'Vibration', 'mm/s'], ['load', 'Load', '%'], ['energy', 'Energy', 'kWh']];

function mean(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

// Mean of the first vs last ``edge`` readings per channel; empty when the window is too short.
export function telemetryTrend(rows = [], edge = 10) {
  if (rows.length < edge * 2) return [];
  return BRIEFING_CHANNELS.map(([key, label, unit]) => {
    const start = mean(rows.slice(0, edge).map((r) => r[key]));
    const end = mean(rows.slice(-edge).map((r) => r[key]));
    if (start == null || end == null) return null;
    const change = end - start;
    return { key, label, unit, start, end, change, pct: start ? (change / Math.abs(start)) * 100 : null };
  }).filter(Boolean);
}
