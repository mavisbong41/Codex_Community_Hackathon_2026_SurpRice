// Planning model for the what-if tools. Every figure here is an editable plant assumption, not a measurement:
// the defaults are placeholders to be replaced with the mill's own figures, and the UI labels them as such.

export const LINE_IDS = ['line1', 'line2', 'line3'];

export const DEFAULT_ASSUMPTIONS = {
  plant: {
    hoursPerShift: 8,
    shiftsPerDay: 2,
    operatingDaysPerMonth: 26,
    oeePct: 80, // share of rated throughput actually achieved over scheduled time
    millingYieldPct: 65, // milled rice out per paddy in
    operatorRatePerHour: 12, // RM per operator-hour
    tariffPerKwh: 0.45, // RM per kWh
    electricalCapacityKw: 2000, // site supply available to the lines
    monthlyOperatingProfit: 45000, // RM, whole plant
  },
  lines: {
    line1: { throughputKgH: 3890, operators: 6, powerKw: 460 },
    line2: { throughputKgH: 3720, operators: 6, powerKw: 450 },
    line3: { throughputKgH: 3760, operators: 6, powerKw: 455 },
  },
  // Per unit added. Price is the purchase quote; the rest is the expected effect on the line it joins.
  machines: {
    husker: { label: 'Paddy Husker', process: 'De-hulling', price: 28000, throughputKgH: 620, operators: -1, powerKw: 85, profitPerMonth: 8200, trainingDays: 2 },
    milling: { label: 'Rice Milling Unit', process: 'Polishing', price: 45000, throughputKgH: 780, operators: -2, powerKw: 95, profitPerMonth: 9500, trainingDays: 1 },
    conveyor: { label: 'Conveyor Belt', process: 'Transport', price: 18500, throughputKgH: 510, operators: 0, powerKw: 60, profitPerMonth: 5800, trainingDays: 1 },
    palletize: { label: 'Palletizing Robot', process: 'Stacking', price: 62000, throughputKgH: 340, operators: -2, powerKw: 70, profitPerMonth: 7100, trainingDays: 3 },
  },
};

export const MACHINE_TYPES = Object.keys(DEFAULT_ASSUMPTIONS.machines);

// Merge stored assumptions over the defaults so a newer default field is never missing.
export function mergeAssumptions(stored) {
  const d = DEFAULT_ASSUMPTIONS;
  const s = stored && typeof stored === 'object' ? stored : {};
  const pick = (base, over) => Object.fromEntries(Object.entries(base).map(([k, v]) => {
    const x = over?.[k];
    return [k, typeof v === 'number' ? (Number.isFinite(Number(x)) && x !== '' && x != null ? Number(x) : v) : (x ?? v)];
  }));
  return {
    plant: pick(d.plant, s.plant),
    lines: Object.fromEntries(LINE_IDS.map((id) => [id, pick(d.lines[id], s.lines?.[id])])),
    machines: Object.fromEntries(MACHINE_TYPES.map((id) => [id, pick(d.machines[id], s.machines?.[id])])),
  };
}

export function isDefault(assumptions) {
  return JSON.stringify(mergeAssumptions(assumptions)) === JSON.stringify(mergeAssumptions(null));
}

const scheduledHoursPerMonth = (p) => p.hoursPerShift * p.shiftsPerDay * p.operatingDaysPerMonth;

// Current figures for the whole plant or one line.
export function baseline(a, scope = 'plant') {
  const ids = scope === 'plant' ? LINE_IDS : [scope];
  const lines = ids.map((id) => a.lines[id]);
  const throughputKgH = lines.reduce((s, l) => s + l.throughputKgH, 0);
  const operators = lines.reduce((s, l) => s + l.operators, 0);
  const powerKw = lines.reduce((s, l) => s + l.powerKw, 0);
  const plantPowerKw = LINE_IDS.reduce((s, id) => s + a.lines[id].powerKw, 0);
  const share = scope === 'plant' ? 1 : a.lines[scope].throughputKgH / LINE_IDS.reduce((s, id) => s + a.lines[id].throughputKgH, 0);
  const monthlyOutputT = (throughputKgH * (a.plant.oeePct / 100) * scheduledHoursPerMonth(a.plant)) / 1000;
  return {
    throughputKgH, operators, powerKw, plantPowerKw,
    monthlyOutputT,
    energyKwhPerT: throughputKgH ? (powerKw * 1000) / throughputKgH : 0,
    monthlyOperatingProfit: a.plant.monthlyOperatingProfit * share,
  };
}

// Adding `qty` units of one machine type to the plant or a line.
export function investment(a, machineType, qty, scope = 'plant') {
  const m = a.machines[machineType];
  const before = baseline(a, scope);
  const throughputKgH = before.throughputKgH + m.throughputKgH * qty;
  const powerKw = before.powerKw + m.powerKw * qty;
  const after = {
    throughputKgH,
    operators: Math.max(0, before.operators + m.operators * qty),
    powerKw,
    monthlyOutputT: (throughputKgH * (a.plant.oeePct / 100) * scheduledHoursPerMonth(a.plant)) / 1000,
    energyKwhPerT: throughputKgH ? (powerKw * 1000) / throughputKgH : 0,
    monthlyOperatingProfit: before.monthlyOperatingProfit + m.profitPerMonth * qty,
  };
  const capex = m.price * qty;
  const monthlyGain = m.profitPerMonth * qty;
  const plantPowerAfterKw = before.plantPowerKw + m.powerKw * qty;
  return {
    machine: m, qty, scope, before, after, capex, monthlyGain,
    paybackMonths: monthlyGain > 0 ? capex / monthlyGain : null,
    power: {
      plantAfterKw: plantPowerAfterKw,
      capacityKw: a.plant.electricalCapacityKw,
      headroomKw: a.plant.electricalCapacityKw - plantPowerAfterKw,
      ok: plantPowerAfterKw <= a.plant.electricalCapacityKw,
    },
    trainingDays: m.trainingDays,
  };
}

// Time, inputs and running cost to produce `targetKg` of milled rice on the chosen lines.
export function productionPlan(a, { targetKg, lineIds, shiftsPerDay, deadlineDays }) {
  const lines = lineIds.map((id) => a.lines[id]);
  const throughputKgH = lines.reduce((s, l) => s + l.throughputKgH, 0);
  const effectiveKgH = throughputKgH * (a.plant.oeePct / 100);
  if (!effectiveKgH || !(targetKg > 0)) return null;
  const runHours = targetKg / effectiveKgH;
  const hoursPerDay = a.plant.hoursPerShift * shiftsPerDay;
  const days = Math.ceil(runHours / hoursPerDay);
  const operators = lines.reduce((s, l) => s + l.operators, 0);
  const powerKw = lines.reduce((s, l) => s + l.powerKw, 0);
  const operatorHours = operators * runHours;
  const energyKwh = powerKw * runHours;
  const labourCost = operatorHours * a.plant.operatorRatePerHour;
  const energyCost = energyKwh * a.plant.tariffPerKwh;
  return {
    throughputKgH, effectiveKgH, runHours, hoursPerDay, days,
    paddyKg: targetKg / (a.plant.millingYieldPct / 100),
    operators, operatorHours, powerKw, energyKwh, labourCost, energyCost,
    totalCost: labourCost + energyCost,
    costPerT: (labourCost + energyCost) / (targetKg / 1000),
    meetsDeadline: deadlineDays > 0 ? days <= deadlineDays : null,
    slackDays: deadlineDays > 0 ? deadlineDays - days : null,
  };
}
