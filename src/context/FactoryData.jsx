import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchBearingAssets, fetchMaintenanceOverview } from '../services/backendApi';
import { deriveAlerts } from '../services/assetView';

const FactoryDataContext = createContext(null);
const REFRESH_MS = 60_000;

export function FactoryDataProvider({ children }) {
  const [overview, setOverview] = useState(null);
  const [bearingAssets, setBearingAssets] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState(null);

  const refresh = useCallback(async (signal) => {
    try {
      const [ov, bearings] = await Promise.all([
        fetchMaintenanceOverview({ signal }),
        fetchBearingAssets({ signal }).catch(() => []),
      ]);
      setOverview(ov);
      setBearingAssets(bearings);
      setError('');
      setUpdatedAt(new Date());
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message || 'Backend unavailable');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);
    const timer = window.setInterval(() => refresh(), REFRESH_MS);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [refresh]);

  const value = useMemo(() => ({
    overview, machines: overview?.machines || [], bearingAssets, error, loading, updatedAt, refresh,
    alerts: deriveAlerts(overview, bearingAssets),
  }), [overview, bearingAssets, error, loading, updatedAt, refresh]);

  return <FactoryDataContext.Provider value={value}>{children}</FactoryDataContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFactoryData() {
  return useContext(FactoryDataContext) || { machines: [], bearingAssets: [], alerts: [], loading: false, error: '', refresh: () => {} };
}
