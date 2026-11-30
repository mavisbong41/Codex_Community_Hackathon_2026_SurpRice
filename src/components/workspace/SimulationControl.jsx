import { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Icon } from '../ui/icons';
import { Button, Callout, SourceTag } from '../ui/kit';
import { T } from '../../styles/theme';
import { useSession } from '../../context/Session';
import { fetchSimulationStatus, runSimulation } from '../../services/backendApi';

// Advances the synthetic factory on demand. The server generates the readings and runs the RUL model;
// a shared cooldown and daily cap protect the free-tier database quota.
const Bar = styled.section`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 12px;
  border: 1px dashed ${T.borderStrong};
  border-radius: 8px;
  background: ${T.surface};
  font-size: 12.5px;
  color: ${T.sub};
`;

const MINUTES = 10;

function timeLabel(iso) {
  return iso ? `${new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })} UTC` : '';
}

export default function SimulationControl({ onAdvanced }) {
  const session = useSession();
  const [status, setStatus] = useState(null);
  const [state, setState] = useState({ busy: false, error: '', ok: '' });

  const load = useCallback((signal) => fetchSimulationStatus({ signal })
    .then(setStatus)
    .catch((err) => { if (err.name !== 'AbortError') setStatus(null); }), []);

  useEffect(() => {
    const controller = new AbortController();
    fetchSimulationStatus({ signal: controller.signal })
      .then(setStatus)
      .catch((err) => { if (err.name !== 'AbortError') setStatus(null); });
    return () => controller.abort();
  }, []);

  // Re-check once the shared cooldown ends so the button enables itself.
  useEffect(() => {
    if (!status?.nextAvailableAt) return undefined;
    const wait = Math.max(1000, new Date(status.nextAvailableAt).getTime() - Date.now() + 1000);
    const timer = window.setTimeout(() => load(), Math.min(wait, 10 * 60 * 1000));
    return () => window.clearTimeout(timer);
  }, [status?.nextAvailableAt, load]);

  const allowed = session.can('demo:simulate');
  const waiting = Boolean(status?.nextAvailableAt) || status?.runsRemainingToday === 0;

  async function advance() {
    setState({ busy: true, error: '', ok: '' });
    try {
      const result = await runSimulation(MINUTES);
      const model = result.machines?.[0]?.modelVersion;
      setState({ busy: false, error: '', ok: `Added ${result.minutesAdded} simulated minutes to ${result.machines.length} machines; predictions refreshed${model ? ` with ${model}` : ''}.` });
      setStatus(result.status);
      onAdvanced?.();
    } catch (err) {
      setState({ busy: false, error: err.message, ok: '' });
      load();
    }
  }

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <Bar aria-label="Demo telemetry simulation">
        <SourceTag source="synthetic" title="Simulated readings, not measurements from physical equipment" />
        <span>
          Demo telemetry is simulated on demand.
          {status?.lastRunAt && <> Last advanced at {timeLabel(status.lastRunAt)}{status.lastRunBy ? ` by ${status.lastRunBy}` : ''}.</>}
          {status && <> {status.runsRemainingToday} of {status.limits.dailyRuns} runs left today.</>}
          {status?.nextAvailableAt && <> Next run from {timeLabel(status.nextAvailableAt)}.</>}
        </span>
        <span style={{ marginLeft: 'auto' }}>
          {allowed
            ? <Button $size="sm" onClick={advance} disabled={state.busy || !status || waiting}>
              <Icon name="clock" size={14} />{state.busy ? 'Simulating…' : `Advance ${MINUTES} simulated minutes`}</Button>
            : <span style={{ color: T.muted }}>Sign in (guest or operator) to advance the simulation.</span>}
        </span>
      </Bar>
      {state.error && <Callout tone="warning" role="alert">{state.error}</Callout>}
      {state.ok && <Callout tone="success" role="status">{state.ok}</Callout>}
    </div>
  );
}
