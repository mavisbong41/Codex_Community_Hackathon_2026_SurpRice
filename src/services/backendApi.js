const API_BASE = import.meta.env?.VITE_API_BASE || "http://127.0.0.1:8000/api";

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

export async function fetchDashboard(assetId, { signal } = {}) {
  const response = await fetch(`${API_BASE}/dashboard/${assetId}`, { signal });
  if (!response.ok) {
    throw new Error(`Dashboard API failed: ${response.status}`);
  }
  return response.json();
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
