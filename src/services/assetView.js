// Asset hierarchy, selection and alert helpers built only from backend responses.

export const LINES = [
  { id: 'line1', label: 'Line 1' },
  { id: 'line2', label: 'Line 2' },
  { id: 'line3', label: 'Line 3' },
];

export function parseAsset(mId) {
  if (!mId || mId === 'overall') return { kind: 'overall', lineId: null, machineId: null };
  if (/^line\d+$/.test(mId)) return { kind: 'line', lineId: mId, machineId: null };
  const match = mId.match(/^(line\d+)-.+$/);
  return match ? { kind: 'machine', lineId: match[1], machineId: mId } : { kind: 'unknown', lineId: null, machineId: mId };
}

export function machineStatus(machine) {
  const state = machine?.prediction?.state;
  if (state === 'Impaired') return 'emergency';
  if (state === 'Watch') return 'warning';
  if (state === 'Healthy') return 'normal';
  if (state === 'Uncalibrated' || state === 'Mixed units') return 'unrated';
  if (state === 'No prediction') return 'pending';
  return 'offline';
}

const SEVERITY = { emergency: 3, warning: 2, unrated: 1, normal: 0, offline: 0 };

export function worstStatus(statuses) {
  return statuses.reduce((worst, s) => ((SEVERITY[s] ?? 0) > (SEVERITY[worst] ?? -1) ? s : worst), 'normal');
}

export function lineStatus(machines, lineId) {
  const members = (machines || []).filter((m) => m.lineId === lineId);
  return members.length ? worstStatus(members.map(machineStatus)) : 'offline';
}

export function assetLabel(mId, machines) {
  const parsed = parseAsset(mId);
  if (parsed.kind === 'overall') return 'Factory overview';
  if (parsed.kind === 'line') return LINES.find((l) => l.id === parsed.lineId)?.label || parsed.lineId;
  const machine = (machines || []).find((m) => m.id === mId);
  if (machine) return machine.name.replace(/^Line \d+ · /, '');
  return mId;
}

export function breadcrumb(mId, machines) {
  const parsed = parseAsset(mId);
  const crumbs = [{ id: 'overall', label: 'Factory' }];
  if (parsed.lineId) crumbs.push({ id: parsed.lineId, label: assetLabel(parsed.lineId, machines) });
  if (parsed.kind === 'machine') crumbs.push({ id: mId, label: assetLabel(mId, machines) });
  return crumbs;
}

// Alerts come only from backend recommendations, degradation assessments and bearing warning evidence.
export function deriveAlerts(overview, bearingAssets = []) {
  const alerts = [];
  for (const machine of overview?.machines || []) {
    const priority = machine.recommendation?.priority;
    const degradation = machine.prediction?.degradation;
    if (priority === 'critical' || priority === 'dueSoon') {
      alerts.push({
        id: `${machine.id}:maintenance`, assetId: machine.id, route: 'maintenance',
        severity: priority === 'critical' ? 'danger' : 'warning',
        title: `${assetLabel(machine.id, overview.machines)}: maintenance ${priority === 'critical' ? 'critical' : 'due soon'}`,
        detail: `Line ${machine.lineId?.replace('line', '')} · ${machine.prediction?.rulValue ?? '—'} ${machine.prediction?.rulUnit ?? ''} estimated (synthetic demo model)`,
      });
    }
    if (degradation?.detected) {
      alerts.push({
        id: `${machine.id}:degradation`, assetId: machine.id, route: 'dashboard',
        severity: degradation.level === 'Impaired' ? 'danger' : 'warning',
        title: `${assetLabel(machine.id, overview.machines)}: sensor degradation ${degradation.level}`,
        detail: degradation.summary,
      });
    }
  }
  for (const asset of bearingAssets) {
    if (asset.degradationEvidence?.status === 'warning') {
      alerts.push({
        id: `${asset.id}:warning`, assetId: asset.id, route: 'bearing', severity: 'warning',
        title: `${asset.sourceDataset?.bearing || asset.name}: provisional vibration warning`,
        detail: `Laboratory replay · since test-minute ${asset.degradationEvidence.firstAlarmMinute}`,
      });
    }
  }
  const order = { danger: 0, warning: 1 };
  return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
}
