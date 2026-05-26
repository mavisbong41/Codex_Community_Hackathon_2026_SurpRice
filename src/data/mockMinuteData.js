export const MOCK_MINUTE_DATA = {
  overall: Array.from({ length: 60 }).map((_, i) => ({
    time: `09:${String(i).padStart(2, "0")}`,
    temp: 36 + (i % 8) * 0.8,
    vibration: 0.8 + (i % 5) * 0.12,
    speed: 118 + (i % 7) * 3,
    load: 72 + (i % 9) * 2,
    energy: 18 + (i % 6) * 0.9,
    anomaly: i === 22 || i === 41,
  })),

  line1: Array.from({ length: 60 }).map((_, i) => ({
    time: `09:${String(i).padStart(2, "0")}`,
    temp: 44 + (i % 10) * 0.9,
    vibration: 1.4 + (i % 6) * 0.18,
    speed: 96 + (i % 8) * 4,
    load: 75 + (i % 10) * 1.8,
    energy: 12 + (i % 5) * 0.7,
    anomaly: i === 17 || i === 38,
  })),

  line2: Array.from({ length: 60 }).map((_, i) => ({
    time: `09:${String(i).padStart(2, "0")}`,
    temp: 47 + (i % 8) * 1.1,
    vibration: 1.8 + (i % 7) * 0.22,
    speed: 88 + (i % 7) * 3,
    load: 79 + (i % 8) * 2.4,
    energy: 13 + (i % 6) * 0.8,
    anomaly: i === 12 || i === 45,
  })),

  line3: Array.from({ length: 60 }).map((_, i) => ({
    time: `09:${String(i).padStart(2, "0")}`,
    temp: 49 + (i % 7) * 1.2,
    vibration: 2.1 + (i % 6) * 0.26,
    speed: 83 + (i % 9) * 2,
    load: 82 + (i % 9) * 2.2,
    energy: 14 + (i % 5) * 0.85,
    anomaly: i === 9 || i === 27 || i === 52,
  })),

  "line1-machine1": Array.from({ length: 60 }).map((_, i) => ({
    time: `09:${String(i).padStart(2, "0")}`,
    temp: 53 + (i % 8) * 1.25,
    vibration: 2.2 + (i % 6) * 0.3,
    speed: 72 + (i % 6) * 3,
    load: 81 + (i % 7) * 2.8,
    energy: 9 + (i % 4) * 0.6,
    anomaly: i === 14 || i === 29 || i === 48,
  })),
};

export function getMinuteDataById(mId) {
  if (MOCK_MINUTE_DATA[mId]) return MOCK_MINUTE_DATA[mId];

  const match = mId?.match(/^(line\d+)-(.+)$/);
  if (!match) return MOCK_MINUTE_DATA.overall;

  const [, lineId, type] = match;
  const baseRows = MOCK_MINUTE_DATA[lineId] || MOCK_MINUTE_DATA.overall;
  const profile = {
    husker: { temp: -3.2, vibration: -0.45, speed: 1.02, load: -2.0, energy: -0.8, anomalyEvery: 0 },
    milling: { temp: -4.1, vibration: -0.55, speed: 1.08, load: -1.5, energy: -0.4, anomalyEvery: 0 },
    conveyor: { temp: -6.8, vibration: -0.75, speed: 0.012, load: -4.0, energy: -1.2, anomalyEvery: lineId === 'line2' ? 31 : 0 },
    palletize: { temp: lineId === 'line3' ? 9.5 : -5.5, vibration: lineId === 'line3' ? 0.95 : -0.65, speed: 0.18, load: -6.0, energy: 0.5, anomalyEvery: lineId === 'line3' ? 19 : 0 },
  }[type] || {};

  return baseRows.map((row, i) => ({
    ...row,
    temp: Number(Math.max(25, row.temp + (profile.temp || 0)).toFixed(1)),
    vibration: Number(Math.max(0.2, row.vibration + (profile.vibration || 0)).toFixed(2)),
    speed: type === 'conveyor'
      ? Number((0.85 + ((i % 5) * (profile.speed || 0.01))).toFixed(2))
      : type === 'palletize'
      ? 14 + (i % 6)
      : Math.round(row.speed * (profile.speed || 1)),
    load: Number(Math.max(35, row.load + (profile.load || 0)).toFixed(1)),
    energy: Number(Math.max(4, row.energy + (profile.energy || 0)).toFixed(1)),
    anomaly: Boolean(row.anomaly && profile.anomalyEvery) || (profile.anomalyEvery ? i % profile.anomalyEvery === 0 : false),
  }));
}

export function getMinuteStats(rows) {
  const avg = (key) =>
    (rows.reduce((sum, r) => sum + Number(r[key] || 0), 0) / rows.length).toFixed(1);

  const max = (key) => Math.max(...rows.map((r) => Number(r[key] || 0))).toFixed(1);
  const latest = rows[rows.length - 1] || {};

  return {
    avgTemp: avg("temp"),
    maxTemp: max("temp"),
    avgVibration: avg("vibration"),
    maxVibration: max("vibration"),
    avgLoad: avg("load"),
    maxLoad: max("load"),
    latest,
    anomalyCount: rows.filter((r) => r.anomaly).length,
  };
}
