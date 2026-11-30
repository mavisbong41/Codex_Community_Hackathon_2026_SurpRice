// Pure view helpers for the Maintenance page, kept separate so they can be tested with node:test.

export const PRIORITY_ORDER = { critical: 0, dueSoon: 1, review: 2, planned: 3 };

export function plannedFor(actions, machineId) {
  return (actions || []).find(action => action.machineId === machineId && action.status === 'planned');
}

export function historyFor(actions, machineId) {
  return (actions || []).filter(action => action.machineId === machineId);
}

export function visibleMachines(machines, viewId) {
  const list = (machines || []).filter(machine => viewId === 'overall' || machine.lineId === viewId);
  return [...list].sort((a, b) => (PRIORITY_ORDER[a.recommendation?.priority] ?? 4) - (PRIORITY_ORDER[b.recommendation?.priority] ?? 4));
}

export function countCritical(machines) {
  return (machines || []).filter(machine => machine.recommendation?.priority === 'critical').length;
}

// The health assessment carries the score; the prediction carries the state. Cycle-based predictions
// have no calibrated score, so the score is shown as N/A rather than inferred.
export function healthLabel(machine) {
  const state = machine?.prediction?.state || 'Unavailable';
  const score = machine?.health?.healthScore ?? machine?.prediction?.healthScore;
  return `${state} · ${score == null ? 'score N/A' : `${score}/100`}`;
}

// Date-only values from the API (YYYY-MM-DD) are rendered at local noon to avoid timezone day shifts.
export function dateLabel(value) {
  if (!value) return 'Not scheduled';
  const parsed = new Date(`${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return 'Invalid date';
  return parsed.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function todayIso(now = new Date()) {
  const pad = number => String(number).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Which controls a machine's detail view may offer. Cycle-based predictions never get a calendar control.
export function scheduleMode(machine, planned) {
  if (planned) return 'reschedule';
  if (machine?.recommendation?.canSchedule) return 'schedule';
  return 'review';
}

export function historyEventLabel(event) {
  if (!event) return '';
  const parts = [`${event.at}: ${event.type}`];
  if (event.from) parts.push(`from ${event.from} to ${event.to}`);
  else if (event.scheduledFor) parts.push(`for ${event.scheduledFor}`);
  let label = parts.join(' ');
  if (event.note) label += ` · ${event.note}`;
  if (event.by?.label) label += ` · by ${event.by.label}`;
  return label;
}

const CSV_COLUMNS = ['id', 'machineId', 'scheduledFor', 'status', 'priority', 'action', 'rulValue', 'rulUnit', 'rulBasis', 'createdAt', 'completedAt'];

export function actionsToCsv(actions) {
  // Text starting with = + - @ (or tab/CR) is run as a formula by spreadsheet apps; prefix it with an apostrophe.
  const neutralise = value => (typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value);
  const escape = value => `"${String(neutralise(value) ?? '').replaceAll('"', '""')}"`;
  return [CSV_COLUMNS.join(','), ...(actions || []).map(action => CSV_COLUMNS.map(key => escape(action[key])).join(','))].join('\r\n');
}
