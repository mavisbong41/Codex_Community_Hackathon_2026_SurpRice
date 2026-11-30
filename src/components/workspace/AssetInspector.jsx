import { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { Icon } from '../ui/icons';
import PermissionGate from '../ui/PermissionGate';
import ApiErrorCallout from '../ui/ApiErrorCallout';
import {
  Button, Callout, Dot, Field, IconButton, KV, LoadingBlock, PanelActions, PanelHeader, PanelTitle, SectionLabel, SourceTag,
  Stat, StatLabel, StatUnit, StatValue, StatusTag, Tag, TextInput,
} from '../ui/kit';
import { LINE_COLORS, STATUS_CONFIG, T } from '../../styles/theme';
import { assetLabel, machineStatus, parseAsset } from '../../services/assetView';
import { calibrateHealthyReference, fetchMachineHealth } from '../../services/backendApi';
import { formatRul, rulBasisLabel } from '../../services/rulUnits';
import { baselineText, degradationLevel, degradationText } from '../../services/degradation';
import { dateLabel } from '../../services/maintenanceView';

const Wrap = styled.aside`
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 8px;
  overflow: hidden;
`;

const Body = styled.div`
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 12px 14px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  align-content: start;
`;

const Block = styled.section`
  display: grid;
  gap: 8px;
  padding-bottom: 12px;
  border-bottom: 1px solid ${T.border};
  &:last-child { border-bottom: none; }
`;

const MachineRow = styled.button.attrs({ type: 'button' })`
  display: grid;
  grid-template-columns: 10px 1fr auto;
  gap: 8px;
  align-items: center;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  text-align: left;
  font-size: 12.5px;
  color: ${T.text};
  cursor: pointer;
  &:hover { background: ${T.surfaceAlt}; border-color: ${T.border}; }
`;

const Muted = styled.p`
  font-size: 12px;
  color: ${T.sub};
  line-height: 1.5;
`;

function toLocalInput(iso) {
  return iso ? iso.slice(0, 16) : '';
}

function ReferenceCalibration({ machineId, onDone }) {
  const [health, setHealth] = useState(null);
  const [form, setForm] = useState({ start: '', end: '' });
  const [state, setState] = useState({ busy: false, error: '', ok: '' });

  const load = useCallback((signal) => fetchMachineHealth(machineId, { signal })
    .then(setHealth)
    .catch((err) => { if (err.name !== 'AbortError') setHealth({ unavailable: true }); }), [machineId]);

  useEffect(() => {
    const controller = new AbortController();
    fetchMachineHealth(machineId, { signal: controller.signal })
      .then(setHealth)
      .catch((err) => { if (err.name !== 'AbortError') setHealth({ unavailable: true }); });
    return () => controller.abort();
  }, [machineId]);

  const ref = health?.healthyReference;
  async function submit(event) {
    event.preventDefault();
    setState({ busy: true, error: '', ok: '' });
    try {
      await calibrateHealthyReference(machineId, `${form.start}:00+00:00`, `${form.end}:00+00:00`);
      setState({ busy: false, error: '', ok: 'Healthy reference calibrated.' });
      await load();
      onDone?.();
    } catch (err) {
      setState({ busy: false, error: err.message, ok: '' });
    }
  }

  return (
    <Block aria-label="Healthy reference">
      <SectionLabel>Healthy reference</SectionLabel>
      {health === null ? <Muted>Loading reference status…</Muted>
        : health.unavailable ? <Muted>Reference status unavailable: the backend could not be reached.</Muted>
        : ref ? <Muted>Calibrated from {ref.from?.slice(0, 16).replace('T', ' ')} to {ref.to?.slice(0, 16).replace('T', ' ')} UTC
        ({ref.source === 'demo_seed_known_healthy' ? 'demo seed, healthy by construction' : 'operator-confirmed period'}).</Muted>
        : <Muted>No healthy reference: degradation without a change in the window is reported as unverified.</Muted>}
      <PermissionGate permission="reference:write" action="recalibrate the healthy reference">
      <form onSubmit={submit} style={{ display: 'grid', gap: 6 }}>
        <Muted>Recalibrate from a period you confirm was healthy (UTC, at least 30 minutes of telemetry).</Muted>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          <Field>From<TextInput type="datetime-local" value={form.start} max={toLocalInput(new Date().toISOString())}
            onChange={(e) => setForm({ ...form, start: e.target.value })} /></Field>
          <Field>To<TextInput type="datetime-local" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></Field>
        </div>
        <div><Button type="submit" $size="sm" disabled={state.busy || !form.start || !form.end}>{state.busy ? 'Calibrating…' : 'Calibrate reference'}</Button></div>
        {state.error && <Callout tone="danger" role="alert">{state.error}</Callout>}
        {state.ok && <Callout tone="success" role="status">{state.ok}</Callout>}
      </form>
      </PermissionGate>
    </Block>
  );
}

export default function AssetInspector({ mId, machines, actions = [], loading, failure, navigate, onClose, onRefresh }) {
  const parsed = parseAsset(mId);
  const machine = machines.find((m) => m.id === mId);
  const lineMachines = parsed.lineId ? machines.filter((m) => m.lineId === parsed.lineId) : machines;

  return (
    <Wrap aria-label="Asset inspector">
      <PanelHeader>
        <PanelTitle><Icon name="info" />Inspector</PanelTitle>
        <PanelActions>
          {onClose && <IconButton title="Hide inspector" aria-label="Hide inspector" onClick={onClose}><Icon name="close" /></IconButton>}
        </PanelActions>
      </PanelHeader>
      <Body>
        {loading && !machines.length && <LoadingBlock label="Loading asset data…" />}
        {failure && !machines.length && <ApiErrorCallout error={failure} compact />}

        {machine ? <>
          <Block>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Dot $color={LINE_COLORS[machine.lineId]} />
              <strong style={{ fontSize: 14 }}>{assetLabel(mId, machines)}</strong>
              <StatusTag status={machineStatus(machine)} />
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Tag>Line {machine.lineId.replace('line', '')}</Tag><Tag>{machine.type}</Tag>
              <SourceTag source="synthetic" title="Telemetry and RUL come from the synthetic demo generator and model" />
            </div>
          </Block>
          <Block>
            <SectionLabel>Remaining useful life</SectionLabel>
            <Stat>
              <StatValue $size="22px" $color={STATUS_CONFIG[machineStatus(machine)]?.color}>{formatRul(machine.prediction)}</StatValue>
              <StatLabel>{rulBasisLabel(machine.prediction?.rulBasis)} · state {machine.prediction?.state || '—'}</StatLabel>
            </Stat>
            <KV>
              <dt>Health score</dt><dd>{machine.health?.healthScore == null ? 'N/A (uncalibrated)' : <>{machine.health.healthScore}<StatUnit>/100</StatUnit></>}</dd>
              <dt>Confidence</dt><dd>{machine.prediction?.confidence == null ? 'N/A' : `${machine.prediction.confidence}%`}</dd>
              <dt>Change point</dt><dd>{machine.prediction?.changePoint || 'None'}</dd>
            </KV>
          </Block>
          <Block>
            <SectionLabel>Sensor degradation</SectionLabel>
            <div><Tag $tone={machine.prediction?.degradation?.level === 'Impaired' ? 'danger' : machine.prediction?.degradation?.level === 'Watch' ? 'warning' : machine.prediction?.degradation?.level === 'Healthy' ? 'success' : 'neutral'}>
              {degradationLevel(machine.prediction?.degradation)}</Tag></div>
            <Muted>{degradationText(machine.prediction?.degradation)} {baselineText(machine.prediction?.degradation)}</Muted>
          </Block>
          <Block>
            <SectionLabel>Maintenance</SectionLabel>
            <Muted>{machine.recommendation?.summary}</Muted>
            {actions.filter((a) => a.machineId === mId).slice(0, 2).map((a) => (
              <Muted key={a.id}><Icon name="wrench" size={12} /> {a.action} · {a.status} · {dateLabel(a.scheduledFor)}</Muted>
            ))}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Button $size="sm" $variant="primary" onClick={() => navigate(`/${mId}/maintenance`)}>Open maintenance plan</Button>
              <Button $size="sm" onClick={() => navigate(`/${mId}/dashboard`)}>Telemetry</Button>
            </div>
          </Block>
          <ReferenceCalibration machineId={mId} onDone={onRefresh} />
        </> : (parsed.kind === 'line' || parsed.kind === 'overall') && machines.length > 0 && <Block>
          <SectionLabel>{parsed.kind === 'line' ? `${assetLabel(mId, machines)} machines` : 'All machines'}</SectionLabel>
          {lineMachines.map((m) => (
            <MachineRow key={m.id} onClick={() => navigate(`/${m.id}/dashboard`)}>
              <Dot $color={STATUS_CONFIG[machineStatus(m)]?.color} />
              <span>{m.name.replace(/^Line \d+ · /, '')}<span style={{ color: T.muted }}> · L{m.lineId.replace('line', '')}</span></span>
              <span className="num" style={{ color: T.sub, fontSize: 12 }}>{formatRul(m.prediction)}</span>
            </MachineRow>
          ))}
          <Muted>Select a machine to inspect its prediction, degradation evidence and maintenance plan.</Muted>
        </Block>}
      </Body>
    </Wrap>
  );
}
