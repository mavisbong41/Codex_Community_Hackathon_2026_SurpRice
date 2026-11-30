// Turn API failures into explanations an evaluator can act on. Kinds:
//   starting  - no answer (network error or timeout): the free backend may be waking from sleep
//   quota     - Firestore's free daily quota is used up (backend code database_quota_exceeded)
//   database  - the database is unreachable, misconfigured or denied
//   auth      - sign-in required or role not allowed
//   error     - anything else
export function describeApiError(error) {
  if (!error) return null;
  const code = error.code;
  if (code === 'timeout' || code === 'unreachable') {
    return {
      kind: 'starting', retryable: true, title: 'Backend not responding yet',
      message: 'The API did not answer. The free hosting plan puts it to sleep after 15 minutes without traffic, and waking '
        + 'takes about a minute. Retrying automatically; no cached or substitute values are shown meanwhile.',
    };
  }
  if (code === 'database_quota_exceeded') {
    return {
      kind: 'quota', retryable: true, title: 'Database daily limit reached',
      message: 'The free Firestore plan\'s daily read quota is used up. Data returns automatically after the quota resets '
        + '(midnight Pacific time). Nothing is substituted in the meantime.',
    };
  }
  if (code === 'database_unavailable' || code === 'database_access_denied' || code === 'database_not_configured') {
    return {
      kind: 'database', retryable: code === 'database_unavailable', title: 'Database unavailable',
      message: error.message || 'The backend is running but cannot reach its database.',
    };
  }
  if (error.status === 401 || error.status === 403) {
    return { kind: 'auth', retryable: false, title: 'Not allowed', message: error.message };
  }
  return { kind: 'error', retryable: error.status >= 500, title: 'Request failed', message: error.message || 'Unexpected error.' };
}

// Delay before the next automatic retry (ms), growing with each consecutive failure.
export function retryDelay(attempt, { base = 15_000, max = 120_000 } = {}) {
  return Math.min(max, base * 2 ** Math.max(0, attempt));
}
