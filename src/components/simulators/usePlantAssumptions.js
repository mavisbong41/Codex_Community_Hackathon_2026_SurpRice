import { useCallback, useState } from 'react';
import { isDefault, mergeAssumptions } from '../../services/plantModel';

const KEY = 'surprice.plantAssumptions.v1';

function load() {
  try {
    return mergeAssumptions(JSON.parse(window.localStorage.getItem(KEY) || 'null'));
  } catch {
    return mergeAssumptions(null);
  }
}

// Plant figures used by the planning tools, kept in this browser only (they are planning inputs, not plant records).
export function usePlantAssumptions() {
  const [assumptions, setAssumptions] = useState(load);
  const save = useCallback((next) => {
    setAssumptions(next);
    try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable: keep in memory */ }
  }, []);
  const update = useCallback((group, id, field, value) => {
    setAssumptions((prev) => {
      const next = group === 'plant'
        ? { ...prev, plant: { ...prev.plant, [field]: value } }
        : { ...prev, [group]: { ...prev[group], [id]: { ...prev[group][id], [field]: value } } };
      try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);
  const reset = useCallback(() => {
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
    setAssumptions(mergeAssumptions(null));
  }, []);
  return { assumptions, update, reset, save, usingDefaults: isDefault(assumptions) };
}
