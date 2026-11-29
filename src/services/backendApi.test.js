import assert from 'node:assert/strict';
import test from 'node:test';
import { completeMaintenance, fetchMaintenanceOverview, rescheduleMaintenance, scheduleMaintenance } from './backendApi.js';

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
    await assert.rejects(completeMaintenance('action-1'), /Maintenance API failed: 500/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
