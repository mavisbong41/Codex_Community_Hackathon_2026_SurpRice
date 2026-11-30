import { useCallback, useEffect, useState } from 'react';
import styled, { css } from 'styled-components';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/ui/icons';
import PermissionGate from '../components/ui/PermissionGate';
import ApiErrorCallout from '../components/ui/ApiErrorCallout';
import {
  Button, Callout, Dot, Field, IconButton, KV, LoadingBlock, Panel, PanelActions, PanelBody, PanelHeader, PanelMeta, PanelTitle,
  SectionLabel, SegmentButton, Segmented, SourceTag, Table, Tag, TextInput, EmptyState,
} from '../components/ui/kit';
import { LINE_COLORS, STATUS_CONFIG, T } from '../styles/theme';
import { completeMaintenance, fetchMaintenanceOverview, rescheduleMaintenance, scheduleMaintenance } from '../services/backendApi';
import { formatRul, rulBasisLabel } from '../services/rulUnits';
import { actionsToCsv, dateLabel, healthLabel, historyEventLabel, historyFor, plannedFor, scheduleMode, todayIso, visibleMachines } from '../services/maintenanceView';
import { baselineText, changePointText, degradationLevel, degradationText } from '../services/degradation';
import { machineStatus, parseAsset } from '../services/assetView';
import { useFactoryData } from '../context/FactoryData';

const PRIORITY = {
  critical: { label: 'Critical', tone: 'danger' },
  dueSoon: { label: 'Due soon', tone: 'warning' },
  planned: { label: 'Planned', tone: 'success' },
  review: { label: 'Manual review', tone: 'neutral' },
};
const FILTERS = ['all', 'critical', 'dueSoon', 'planned', 'review'];

const Page = styled.div`
  display: grid;
  gap: 12px;
  align-content: start;
`;

const Summary = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 8px;
  > div { padding: 9px 16px; border-right: 1px solid ${T.border}; display: grid; gap: 2px; min-width: 112px; }
  > div:last-child { border-right: none; flex: 1; }
  .label { font-size: 11.5px; color: ${T.muted}; }
  .value { font-size: 19px; font-family: 'IBM Plex Mono', monospace; color: ${T.text}; }
`;

const Body = styled.div`
  display: grid;
  gap: 12px;
  align-items: start;
  grid-template-columns: ${(p) => (p.$detail ? 'minmax(0, 1fr) minmax(320px, 380px)' : 'minmax(0, 1fr)')};
  @media (max-width: 1100px) { grid-template-columns: minmax(0, 1fr); }
`;

const Row = styled.tr`
  cursor: pointer;
  ${(p) => p.$selected && css`td { background: ${T.accentL} !important; } td:first-child { box-shadow: inset 3px 0 0 ${T.accent}; }`}
`;

const RowButton = styled.button.attrs({ type: 'button' })`
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  color: ${T.text};
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  text-align: left;
`;

const Timeline = styled.ol`
  list-style: none;
  display: grid;
  gap: 8px;
  li { position: relative; padding-left: 16px; font-size: 12px; color: ${T.sub}; }
  li::before { content: ''; position: absolute; left: 3px; top: 6px; width: 7px; height: 7px; border-radius: 50%; background: ${T.borderStrong}; }
  li.completed::before { background: ${T.success}; }
  li.rescheduled::before { background: ${T.info}; }
  li.scheduled::before { background: ${T.accent}; }
`;

const Para = styled.p`
  font-size: 12.5px;
  color: ${T.sub};
  line-height: 1.55;
`;

function downloadActions(actions) {
  const url = URL.createObjectURL(new Blob([actionsToCsv(actions)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'maintenance-actions.csv';
  link.click();
  URL.revokeObjectURL(url);
}

function PlanDetail({ machine, actions, busy, current, setCurrent, run, onClose }) {
  const planned = plannedFor(actions, machine.id);
  const history = historyFor(actions, machine.id);
  const mode = scheduleMode(machine, planned);
  const priority = PRIORITY[machine.recommendation.priority] || PRIORITY.review;
  const { date, note } = current;

  return (
    <Panel aria-label="Maintenance plan detail" style={{ position: 'sticky', top: 0 }}>
      <PanelHeader>
        <PanelTitle><Dot $color={LINE_COLORS[machine.lineId]} />{machine.name.replace(/^Line \d+ · /, '')}</PanelTitle>
        <Tag $tone={priority.tone}>{priority.label}</Tag>
        <PanelActions><IconButton aria-label="Close detail" title="Close detail" onClick={onClose}><Icon name="close" /></IconButton></PanelActions>
      </PanelHeader>
      <PanelBody style={{ display: 'grid', gap: 14 }}>
        <section style={{ display: 'grid', gap: 6 }}>
          <SectionLabel>Recommendation</SectionLabel>
          <Para>{machine.recommendation.summary}</Para>
        </section>
        <section style={{ display: 'grid', gap: 6 }}>
          <SectionLabel>Evidence</SectionLabel>
          <KV>
            <dt>RUL</dt><dd className="num">{formatRul(machine.prediction)}</dd>
            <dt>Model basis</dt><dd>{rulBasisLabel(machine.prediction?.rulBasis)}</dd>
            <dt>Health</dt><dd>{healthLabel(machine)}</dd>
            <dt>Degradation</dt><dd>{degradationLevel(machine.prediction?.degradation)}</dd>
          </KV>
          <Para>{degradationText(machine.prediction?.degradation)} {changePointText(machine.prediction)}. {baselineText(machine.prediction?.degradation)}</Para>
        </section>
        <section style={{ display: 'grid', gap: 8 }}>
          <SectionLabel>{{ reschedule: 'Planned maintenance', schedule: 'Confirm a maintenance plan', review: 'Manual review required' }[mode]}</SectionLabel>
          {mode === 'review' ? <Callout tone="warning" title="No calendar scheduling">
            This prediction is not in validated operating hours (for example cycle-based), so a date cannot be derived. Review it manually.
          </Callout> : <PermissionGate permission="maintenance:write" sandboxPermission="sandbox:maintenance" action="schedule, reschedule or complete maintenance">
            {planned && <Para><strong style={{ color: T.text }}>{dateLabel(planned.scheduledFor)}</strong> · {planned.action}</Para>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, alignItems: 'end' }}>
              <Field>{planned ? 'New date' : 'Maintenance date'}
                <TextInput type="date" aria-label="Maintenance date" min={todayIso()} value={date} onChange={(e) => setCurrent({ date: e.target.value })} /></Field>
              <Button $variant="primary" disabled={busy || !date} onClick={() => run(
                () => (planned ? rescheduleMaintenance(planned.id, date) : scheduleMaintenance(machine.id, { scheduledFor: date })),
                planned ? 'Maintenance date updated and recorded.' : 'Maintenance plan confirmed and recorded.',
              )}>{busy ? 'Saving…' : planned ? 'Reschedule' : 'Confirm schedule'}</Button>
            </div>
            {planned && <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, alignItems: 'end' }}>
              <Field>Completion note
                <TextInput aria-label="Completion note" placeholder="Work carried out (optional)" value={note} onChange={(e) => setCurrent({ note: e.target.value })} /></Field>
              <Button disabled={busy} onClick={() => run(() => completeMaintenance(planned.id, note), 'Maintenance completion recorded.')}>
                <Icon name="check" size={14} />Mark completed</Button>
            </div>}
          </PermissionGate>}
        </section>
        <section style={{ display: 'grid', gap: 8 }}>
          <SectionLabel>History</SectionLabel>
          {history.length === 0 ? <Para>No maintenance actions recorded yet.</Para> : history.map((action) => (
            <div key={action.id} style={{ display: 'grid', gap: 6, paddingBottom: 8, borderBottom: `1px solid ${T.border}` }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5 }}>
                <strong style={{ fontWeight: 600 }}>{action.action}</strong>
                <Tag $tone={action.status === 'completed' ? 'success' : 'accent'}>{action.status}</Tag>{action.sandbox && <Tag $tone="warning" title={`Private guest record, expires ${action.expiresAt}`}>Sandbox</Tag>}
              </div>
              <Para>{dateLabel(action.scheduledFor)} · RUL at scheduling {formatRul(action)}</Para>
              <Timeline>{(action.history || []).map((event, i) => <li key={`${action.id}-${i}`} className={event.type}>{historyEventLabel(event)}</li>)}</Timeline>
            </div>
          ))}
        </section>
      </PanelBody>
    </Panel>
  );
}

export default function Maintenance({ mId }) {
  const navigate = useNavigate();
  const { refresh: refreshShared } = useFactoryData();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('all');
  // Form inputs and the success message belong to the machine they were entered for.
  const [form, setForm] = useState({ mId, date: '', note: '', message: '' });
  const current = form.mId === mId ? form : { mId, date: '', note: '', message: '' };
  const parsed = parseAsset(mId);

  const load = useCallback(async (signal) => {
    try {
      const data = await fetchMaintenanceOverview({ signal });
      setOverview(data);
      setLoadError(null);
    } catch (err) {
      if (err.name !== 'AbortError') setLoadError(err);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function run(operation, success) {
    setBusy(true); setError(''); setForm({ ...current, message: '' });
    try {
      const result = await operation();
      await load();
      refreshShared();
      setForm({ mId, date: '', note: '', message: result?.sandbox ? `${success} Saved in your private guest sandbox (expires in 24 hours).` : success });
    } catch (err) {
      setError(err.message || 'Maintenance action failed.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Panel><PanelBody><LoadingBlock label="Loading maintenance predictions and actions…" rows={5} /></PanelBody></Panel>;
  if (!overview) {
    return <ApiErrorCallout error={loadError || Object.assign(new Error('The maintenance API did not respond.'), { code: 'unreachable' })}
      onRetry={() => { setLoading(true); load(); }} />;
  }

  const machines = overview.machines || [];
  const actions = overview.actions || [];
  const scopeId = parsed.kind === 'machine' ? parsed.lineId : mId;
  const scoped = visibleMachines(machines, scopeId);
  const counts = Object.fromEntries(FILTERS.slice(1).map((p) => [p, scoped.filter((m) => m.recommendation.priority === p).length]));
  const rows = filter === 'all' ? scoped : scoped.filter((m) => m.recommendation.priority === filter);
  const selected = machines.find((m) => m.id === mId);
  const machineActions = actions.filter((a) => a.assetKind !== 'bearing');
  const labActions = actions.filter((a) => a.assetKind === 'bearing');
  const openPlans = machineActions.filter((a) => a.status === 'planned' && scoped.some((m) => m.id === a.machineId)).length;

  return (
    <Page>
      {error && <Callout tone="danger" role="alert" title="Action failed">{error}</Callout>}
      {current.message && <Callout tone="success" role="status">{current.message}</Callout>}

      <Summary aria-label="Maintenance summary">
        {FILTERS.slice(1).map((p) => (
          <div key={p}><span className="label">{PRIORITY[p].label}</span>
            <span className="value" style={{ color: counts[p] && p !== 'planned' && p !== 'review' ? STATUS_CONFIG[p === 'critical' ? 'emergency' : 'warning'].color : T.text }}>{counts[p]}</span></div>
        ))}
        <div><span className="label">Open plans</span><span className="value">{openPlans}</span></div>
        <div style={{ alignContent: 'center' }}>
          <span className="label">Cost and downtime are not recorded by this system; no savings figures are shown.</span>
          <span style={{ marginTop: 4 }}><SourceTag source="synthetic" title="Recommendations come from the synthetic demo model" /></span>
        </div>
      </Summary>

      <Body $detail={Boolean(selected)}>
        <Panel>
          <PanelHeader>
            <PanelTitle><Icon name="wrench" />{parsed.lineId ? `Line ${parsed.lineId.replace('line', '')} machines` : 'All machines'}</PanelTitle>
            <PanelMeta>{rows.length} of {scoped.length}</PanelMeta>
            <PanelActions>
              <Segmented role="group" aria-label="Filter by priority">
                {FILTERS.map((f) => (
                  <SegmentButton key={f} $active={filter === f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                    {f === 'all' ? 'All' : PRIORITY[f].label}
                  </SegmentButton>
                ))}
              </Segmented>
              <Button $size="sm" onClick={() => downloadActions(actions)} disabled={!actions.length}><Icon name="download" size={14} />Export CSV</Button>
            </PanelActions>
          </PanelHeader>
          {rows.length === 0 ? <EmptyState icon="check" title="No machines match this filter">Choose another priority or select a different line.</EmptyState> : (
            <div style={{ overflowX: 'auto' }}>
              <Table>
                <thead><tr><th>Machine</th><th>Urgency</th><th className="num">RUL</th><th>Degradation</th><th>Next scheduled</th><th>Plan</th></tr></thead>
                <tbody>{rows.map((m) => {
                  const planned = plannedFor(actions, m.id);
                  const priority = PRIORITY[m.recommendation.priority] || PRIORITY.review;
                  return (
                    <Row key={m.id} $selected={m.id === mId} onClick={() => navigate(`/${m.id}/maintenance`)}>
                      <td><RowButton onClick={(e) => { e.stopPropagation(); navigate(`/${m.id}/maintenance`); }} aria-current={m.id === mId ? 'true' : undefined}>
                        <Dot $color={STATUS_CONFIG[machineStatus(m)]?.color} />{m.name.replace(/^Line \d+ · /, '')}
                        <span style={{ color: T.muted, fontWeight: 400 }}>L{m.lineId.replace('line', '')}</span></RowButton></td>
                      <td><Tag $tone={priority.tone}>{priority.label}</Tag></td>
                      <td className="num">{formatRul(m.prediction)}</td>
                      <td>{degradationLevel(m.prediction?.degradation).replace(' (no healthy reference)', '')}</td>
                      <td>{planned ? dateLabel(planned.scheduledFor) : <span style={{ color: T.muted }}>Not scheduled</span>}</td>
                      <td>{planned ? <Tag $tone="accent">Planned</Tag> : m.recommendation.canSchedule ? <span style={{ color: T.sub }}>Schedule</span> : <span style={{ color: T.muted }}>Review</span>}</td>
                    </Row>
                  );
                })}</tbody>
              </Table>
            </div>
          )}
        </Panel>
        {selected && <PlanDetail machine={selected} actions={machineActions} busy={busy} current={current}
          setCurrent={(changes) => setForm({ ...current, ...changes })} run={run}
          onClose={() => navigate(`/${selected.lineId}/maintenance`)} />}
      </Body>

      <Panel>
        <PanelHeader>
          <PanelTitle><Icon name="bearing" />Laboratory bearing inspections</PanelTitle>
          <PanelMeta>real measured data · historical replay</PanelMeta>
          <PanelActions><Button $size="sm" $variant="ghost" onClick={() => navigate(`/${mId}/bearing`)}>Open bearing data<Icon name="chevronRight" size={12} /></Button></PanelActions>
        </PanelHeader>
        {labActions.length === 0 ? <PanelBody><Para>No inspections recorded for laboratory bearing assets.</Para></PanelBody> : (
          <Table>
            <thead><tr><th>Asset</th><th>Action</th><th>Trigger</th><th>Date (operator-chosen)</th><th>Status</th></tr></thead>
            <tbody>{labActions.map((a) => (
              <tr key={a.id}><td>{a.machineId}</td><td>{a.action}</td>
                <td>{a.trigger === 'vibration_warning' ? <Tag $tone="warning">Vibration warning</Tag> : <Tag>Manual</Tag>}</td>
                <td>{dateLabel(a.scheduledFor)}</td><td><Tag $tone={a.status === 'completed' ? 'success' : 'accent'}>{a.status}</Tag>{a.sandbox && <> <Tag $tone="warning">Sandbox</Tag></>}</td></tr>
            ))}</tbody>
          </Table>
        )}
      </Panel>
    </Page>
  );
}
