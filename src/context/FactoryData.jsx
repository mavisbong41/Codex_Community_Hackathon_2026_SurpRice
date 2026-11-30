import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { fetchBearingAssets, fetchMaintenanceOverview } from '../services/backendApi';
import { deriveAlerts } from '../services/assetView';
import { describeApiError, retryDelay } from '../services/apiErrors';

const FactoryDataContext = createContext(null);
// Shared factory state refreshes every 5 minutes while the tab is visible (each refresh costs Firestore reads on the
// free daily quota). Hidden tabs do not poll; returning to a tab refreshes it if the data is older than that.
const REFRESH_MS = 5 * 60_000;

function pageVisible() {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

export function FactoryDataProvider({ children }) {
  const [overview, setOverview] = useState(null);
  const [bearingAssets, setBearingAssets] = useState([]);
  const [failure, setFailure] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [nextRetryAt, setNextRetryAt] = useState(null);
  const timer = useRef(null);
  const failures = useRef(0);
  const lastSuccess = useRef(0);

  const refresh = useCallback(async () => {
    window.clearTimeout(timer.current);
    setRefreshing(true);
    let delay = REFRESH_MS;
    try {
      const [ov, bearings] = await Promise.all([
        fetchMaintenanceOverview(),
        fetchBearingAssets().catch(() => []),
      ]);
      setOverview(ov);
      setBearingAssets(bearings);
      setFailure(null);
      setUpdatedAt(new Date());
      failures.current = 0;
      lastSuccess.current = Date.now();
      setNextRetryAt(null);
    } catch (err) {
      setFailure(err);
      // Keep the last good data; retry sooner while the failure is transient.
      if (describeApiError(err)?.retryable) {
        delay = retryDelay(failures.current);
        failures.current += 1;
        setNextRetryAt(Date.now() + delay);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      if (pageVisible()) timer.current = window.setTimeout(() => refresh(), delay);
    }
  }, []);

  useEffect(() => {
    refresh();
    const onVisibility = () => {
      if (!pageVisible()) {
        window.clearTimeout(timer.current);
      } else if (Date.now() - lastSuccess.current >= REFRESH_MS || failures.current > 0) {
        refresh();
      } else {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => refresh(), REFRESH_MS - (Date.now() - lastSuccess.current));
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { window.clearTimeout(timer.current); document.removeEventListener('visibilitychange', onVisibility); };
  }, [refresh]);

  const value = useMemo(() => ({
    overview, machines: overview?.machines || [], bearingAssets, loading, refreshing, updatedAt, refresh,
    failure, error: failure ? (describeApiError(failure)?.title || failure.message) : '', stale: Boolean(failure && overview),
    nextRetryAt, alerts: deriveAlerts(overview, bearingAssets),
  }), [overview, bearingAssets, failure, loading, refreshing, updatedAt, refresh, nextRetryAt]);

  return <FactoryDataContext.Provider value={value}>{children}</FactoryDataContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFactoryData() {
  return useContext(FactoryDataContext) || {
    machines: [], bearingAssets: [], alerts: [], loading: false, refreshing: false, error: '', failure: null,
    stale: false, nextRetryAt: null, refresh: () => {},
  };
}
