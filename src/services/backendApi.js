// Production builds must set VITE_API_BASE; the localhost default applies only to development and tests.
const API_BASE = (import.meta.env?.VITE_API_BASE || (import.meta.env?.PROD ? '' : 'http://127.0.0.1:8000/api')).replace(/\/$/, '');

export const apiConfigured = Boolean(API_BASE);

// Supplies the signed-in user's Firebase ID token (or null). Set by firebaseClient when auth is configured.
let tokenProvider = async () => null;

export function setAuthTokenProvider(provider) {
  tokenProvider = provider || (async () => null);
}

async function withAuth(options = {}) {
  const token = await tokenProvider().catch(() => null);
  if (!token) return options;
  return { ...options, headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` } };
}

export function fetchDashboard(assetId, { signal } = {}) {
  return maintenanceRequest(`/dashboard/${encodeURIComponent(assetId)}`, { signal });
}

// Who the backend says the caller is: { authenticated, role, label, permissions }.
export function fetchSession({ signal } = {}) {
  return maintenanceRequest('/session', { signal });
}

export async function scheduleMaintenance(machineId, payload = {}) {
  return maintenanceRequest(`/maintenance/${encodeURIComponent(machineId)}/schedule`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function errorDetail(detail) {
  if (typeof detail === 'string') return detail;
  // FastAPI request-validation errors arrive as a list of { loc, msg } objects.
  if (Array.isArray(detail)) return detail.map(item => item?.msg || String(item)).join('; ');
  return '';
}

async function maintenanceRequest(path, options = {}) {
  if (!API_BASE) throw new Error('This build has no API address configured (VITE_API_BASE).');
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, await withAuth(options));
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('The SurpRice API is unreachable. Check that the backend is running.', { cause: err });
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(errorDetail(body.detail) || `API request failed: ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export function fetchMaintenanceOverview({ signal } = {}) {
  return maintenanceRequest('/maintenance/overview', { signal });
}

export function rescheduleMaintenance(actionId, scheduledFor) {
  return maintenanceRequest(`/maintenance/actions/${encodeURIComponent(actionId)}/reschedule`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scheduledFor }),
  });
}

export function completeMaintenance(actionId, note = '') {
  return maintenanceRequest(`/maintenance/actions/${encodeURIComponent(actionId)}/complete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note }),
  });
}

export function fetchBearingAssets({ signal } = {}) {
  return maintenanceRequest('/bearing-assets', { signal });
}

export function fetchBearingAsset(assetId, { signal } = {}) {
  return maintenanceRequest(`/bearing-assets/${encodeURIComponent(assetId)}`, { signal });
}

export function scheduleBearingInspection(assetId, scheduledFor, operatorConfirmed, note = '') {
  return maintenanceRequest(`/bearing-assets/${encodeURIComponent(assetId)}/inspections`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scheduledFor, operatorConfirmed, note }),
  });
}

export function fetchMachineHealth(machineId, { signal } = {}) {
  return maintenanceRequest(`/machines/${encodeURIComponent(machineId)}/health`, { signal });
}

export function calibrateHealthyReference(machineId, start, end) {
  return maintenanceRequest(`/machines/${encodeURIComponent(machineId)}/healthy-reference`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ start, end }),
  });
}

export function fetchSimulationStatus({ signal } = {}) {
  return maintenanceRequest('/demo/simulation', { signal });
}

export function runSimulation(minutes) {
  return maintenanceRequest('/demo/simulation', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ minutes }),
  });
}
