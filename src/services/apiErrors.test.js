import assert from 'node:assert/strict';
import test from 'node:test';
import { describeApiError, retryDelay } from './apiErrors.js';

test('classifies cold start, quota, database and auth failures', () => {
  assert.equal(describeApiError(Object.assign(new Error('x'), { code: 'timeout' })).kind, 'starting');
  assert.equal(describeApiError(Object.assign(new Error('x'), { code: 'unreachable' })).kind, 'starting');
  const quota = describeApiError(Object.assign(new Error('x'), { status: 503, code: 'database_quota_exceeded' }));
  assert.deepEqual([quota.kind, quota.retryable], ['quota', true]);
  const denied = describeApiError(Object.assign(new Error('denied'), { status: 503, code: 'database_access_denied' }));
  assert.deepEqual([denied.kind, denied.retryable, denied.message], ['database', false, 'denied']);
  assert.equal(describeApiError(Object.assign(new Error('no'), { status: 403 })).kind, 'auth');
  assert.equal(describeApiError(null), null);
});

test('retry delay backs off and is capped', () => {
  assert.deepEqual([0, 1, 2, 3, 10].map((n) => retryDelay(n)), [15000, 30000, 60000, 120000, 120000]);
});
