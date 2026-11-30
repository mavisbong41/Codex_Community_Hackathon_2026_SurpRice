import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completeMaintenance, fetchMaintenanceOverview, rescheduleMaintenance, scheduleMaintenance, setAuthTokenProvider,
} from './backendApi.js';

test('requests carry the signed-in user token, and none when signed out', async () => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, options = {}) => {
    seen.push(options.headers?.Authorization);
    return { ok: true, json: async () => ({}) };
  };
  try {
    await scheduleMaintenance('m1', { scheduledFor: '2026-12-03' });
    setAuthTokenProvider(async () => 'id-token-1');
    await completeMaintenance('a1', 'done');
    setAuthTokenProvider(async () => { throw new Error('token refresh failed'); });
    await completeMaintenance('a1', 'again');
    assert.deepEqual(seen, [undefined, 'Bearer id-token-1', undefined]);
  } finally {
    setAuthTokenProvider(null);
    globalThis.fetch = originalFetch;
  }
});

test('authorization failures keep the backend message and status', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 403, json: async () => ({ detail: 'Your role (viewer) is not allowed to perform this action' }) });
  try {
    await assert.rejects(scheduleMaintenance('m1', {}), (err) => err.status === 403 && /viewer/.test(err.message));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('maintenance client completes overview, schedule, reschedule and completion with actual API responses', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, method: options.method || 'GET', body: options.body && JSON.parse(options.body) });
    return { ok: true, json: async () => ({ id: 'action-1', machines: [], actions: [] }) };
  };
  try {
    await fetchMaintenanceOverview();
    await scheduleMaintenance('machine-1', { scheduledFor: '2026-12-03' });
    await rescheduleMaintenance('action-1', '2026-12-05');
    await completeMaintenance('action-1', 'Bearing replaced');
    assert.deepEqual(requests.map(request => request.method), ['GET', 'POST', 'PATCH', 'POST']);
    assert.deepEqual(requests.map(request => new URL(request.url).pathname), [
      '/api/maintenance/overview', '/api/maintenance/machine-1/schedule',
      '/api/maintenance/actions/action-1/reschedule', '/api/maintenance/actions/action-1/complete',
    ]);
    assert.equal(requests[1].body.scheduledFor, '2026-12-03');
    assert.equal(requests[2].body.scheduledFor, '2026-12-05');
    assert.equal(requests[3].body.note, 'Bearing replaced');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('maintenance client exposes backend validation errors', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 422, json: async () => ({ detail: 'Cycle-based RUL cannot be scheduled' }) });
  try {
    await assert.rejects(scheduleMaintenance('engine', { scheduledFor: '2026-12-03' }), /Cycle-based RUL/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('maintenance client flattens FastAPI validation errors', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 422, json: async () => ({ detail: [{ loc: ['body', 'scheduledFor'], msg: 'Field required' }] }) });
  try {
    await assert.rejects(rescheduleMaintenance('action-1', undefined), { message: 'Field required' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('maintenance client reports an unreachable backend and passes aborts through', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(fetchMaintenanceOverview(), /unreachable/);
    globalThis.fetch = async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); };
    await assert.rejects(fetchMaintenanceOverview(), { name: 'AbortError' });
    globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => { throw new SyntaxError('not json'); } });
    await assert.rejects(completeMaintenance('action-1'), /API request failed: 500/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('requests time out instead of hanging and keep the backend reason code', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  try {
    const { fetchMaintenanceOverview: overview } = await import('./backendApi.js');
    await assert.rejects(overview({ timeoutMs: 20 }), (err) => err.code === 'timeout');
    globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({ detail: 'quota', code: 'database_quota_exceeded' }) });
    await assert.rejects(overview(), (err) => err.status === 503 && err.code === 'database_quota_exceeded');
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(overview(), (err) => err.code === 'unreachable');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
