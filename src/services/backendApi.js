const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000/api";

export async function fetchDashboard(assetId, { signal } = {}) {
  const response = await fetch(`${API_BASE}/dashboard/${assetId}`, { signal });
  if (!response.ok) {
    throw new Error(`Dashboard API failed: ${response.status}`);
  }
  return response.json();
}

export async function fetchImplementationReadiness({ signal } = {}) {
  const response = await fetch(`${API_BASE}/implementation`, { signal });
  if (!response.ok) {
    throw new Error(`Implementation API failed: ${response.status}`);
  }
  return response.json();
}

export async function postTelemetry(machineId, payload) {
  const response = await fetch(`${API_BASE}/machines/${machineId}/telemetry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`Telemetry API failed: ${response.status}`);
  }
  return response.json();
}

export async function scheduleMaintenance(machineId, payload = {}) {
  const response = await fetch(`${API_BASE}/maintenance/${machineId}/schedule`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`Maintenance API failed: ${response.status}`);
  }
  return response.json();
}
