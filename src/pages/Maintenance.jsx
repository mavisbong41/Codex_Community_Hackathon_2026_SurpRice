import { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { useNavigate } from 'react-router-dom';
import GlassCard from '../components/ui/GlassCard';
import { T } from '../styles/theme';
import { completeMaintenance, fetchMaintenanceOverview, rescheduleMaintenance, scheduleMaintenance } from '../services/backendApi';
import { formatRul, rulBasisLabel } from '../services/rulUnits';
import { baselineText, changePointText, degradationLevel, degradationText } from '../services/degradation';
import { actionsToCsv, countCritical, dateLabel, healthLabel, historyEventLabel, historyFor, plannedFor, scheduleMode, todayIso, visibleMachines } from '../services/maintenanceView';

const Page = styled.div`display:flex;flex-direction:column;gap:16px;width:100%;`;
const Cards = styled.div`display:grid;grid-template-columns:repeat(3,1fr);gap:16px;@media(max-width:800px){grid-template-columns:1fr;}`;
const Card = styled(GlassCard)`padding:16px 18px;`;
const Label = styled.div`font-size:.6rem;color:${T.muted};letter-spacing:.16em;text-transform:uppercase;font-weight:700;margin-bottom:8px;`;
const Value = styled.div`font-size:1.6rem;font-weight:300;color:${p => p.$color || T.text};`;
const Sub = styled.div`font-size:.72rem;color:${T.sub};margin-top:6px;`;
const Heading = styled.div`font-size:.72rem;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:${T.muted};`;
const TableCard = styled(GlassCard)`padding:0;overflow-x:auto;`;
const Table = styled.table`width:100%;border-collapse:collapse;text-align:left;font-size:.75rem;`;
const Th = styled.th`padding:14px;color:${T.muted};font-size:.6rem;letter-spacing:.12em;text-transform:uppercase;border-bottom:1px solid ${T.border};`;
const Td = styled.td`padding:14px;border-bottom:1px solid ${T.border};color:${T.text};vertical-align:top;`;
const Badge = styled.span`display:inline-block;padding:5px 9px;border-radius:12px;background:${p => p.$tone === 'critical' ? 'rgba(220,38,38,.1)' : p.$tone === 'dueSoon' ? 'rgba(217,119,6,.1)' : p.$tone === 'review' ? 'rgba(100,116,139,.14)' : 'rgba(5,150,105,.1)'};color:${p => p.$tone === 'critical' ? T.danger : p.$tone === 'dueSoon' ? T.warning : p.$tone === 'review' ? T.sub : T.success};font-weight:700;`;
const Button = styled.button`border:1px solid ${T.border};border-radius:8px;background:rgba(255,255,255,.6);color:${T.text};padding:8px 12px;cursor:pointer;font-size:.72rem;margin:3px 5px 3px 0;&:disabled{opacity:.45;cursor:not-allowed;}`;
const Input = styled.input`border:1px solid ${T.border};border-radius:8px;padding:8px;color:${T.text};background:white;font:inherit;max-width:100%;`;
const DetailGrid = styled.div`display:grid;grid-template-columns:1fr 1fr;gap:16px;@media(max-width:800px){grid-template-columns:1fr;}`;
const Notice = styled(Card)`color:${T.sub};font-size:.8rem;`;

const priorityLabel = { critical: '🔴 Critical', dueSoon: '🟠 Due soon', planned: '🟢 Planned', review: '⚪ Manual review' };
function downloadActions(actions) {
  const url = URL.createObjectURL(new Blob([actionsToCsv(actions)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'maintenance-actions.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export default function Maintenance({ mId }) {
  const navigate = useNavigate();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Form inputs and the success message belong to the machine they were entered for.
  const [form, setForm] = useState({ mId, date: '', note: '', message: '' });
  const current = form.mId === mId ? form : { mId, date: '', note: '', message: '' };
  const { date, note, message } = current;
  const setDate = value => setForm({ ...current, date: value });
  const setNote = value => setForm({ ...current, note: value });
  const load = useCallback(async signal => {
    try {
      const data = await fetchMaintenanceOverview({ signal });
      setOverview(data);
      setError('');
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message || 'Could not load maintenance data.');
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
      await operation();
      await load();
      setForm({ mId, date: '', note: '', message: success });
    } catch (err) {
      setError(err.message || 'Maintenance action failed.');
    } finally {
      setBusy(false);
    }
  }
  const machines = overview?.machines || [];
  const actions = overview?.actions || [];
  const selected = machines.find(machine => machine.id === mId);
  const visible = visibleMachines(machines, mId);
  const highRisk = countCritical(visible);
  if (loading) return <Page><Notice role="status">Loading maintenance predictions and actions…</Notice></Page>;
  if (!overview) return <Page><Notice role="alert">{error || 'Maintenance data is unavailable.'} <Button onClick={() => { setLoading(true); load(); }}>Retry</Button></Notice></Page>;
  if (selected) {
    const planned = plannedFor(actions, selected.id);
    const history = historyFor(actions, selected.id);
    const mode = scheduleMode(selected, planned);
    return <Page>
      {error && <Notice role="alert">{error} <Button onClick={() => load()}>Retry</Button></Notice>}
      {message && <Notice role="status">{message}</Notice>}
      <DetailGrid>
        <Card>
          <Heading>📅 Next Scheduled</Heading>
          <Value $color={selected.recommendation.priority === 'critical' ? T.danger : T.text}>{dateLabel(planned?.scheduledFor)}</Value>
          <Sub>Remaining useful life: {formatRul(selected.prediction)} · {rulBasisLabel(selected.prediction?.rulBasis)}</Sub>
          <Sub>Health: {healthLabel(selected)}</Sub>
          <Sub>Sensor degradation: {degradationLevel(selected.prediction?.degradation)} · {degradationText(selected.prediction?.degradation)}</Sub>
          <Sub>{changePointText(selected.prediction)}. {baselineText(selected.prediction?.degradation)}</Sub>
          <Notice style={{ marginTop: 16 }}><strong>Prediction-based recommendation</strong><div>{selected.recommendation.summary}</div></Notice>
          <Heading style={{ marginTop: 16 }}>{{ reschedule: '📅 Reschedule maintenance', schedule: '✅ Confirm maintenance plan', review: '🔎 Manual review required' }[mode]}</Heading>
          {mode !== 'review' ? <>
            <Sub>{planned?.action || `Inspect ${selected.name} based on its RUL forecast`}</Sub>
            <Input type="date" aria-label="Maintenance date" min={todayIso()} value={date} onChange={event => setDate(event.target.value)} />
            <Button disabled={busy || !date} onClick={() => run(
              () => planned ? rescheduleMaintenance(planned.id, date) : scheduleMaintenance(selected.id, { scheduledFor: date }),
              planned ? 'Maintenance date updated and recorded.' : 'Maintenance plan confirmed and recorded.',
            )}>{busy ? 'Saving…' : planned ? 'Confirm new date' : 'Confirm schedule'}</Button>
            {planned && <div style={{ marginTop: 12 }}><Input aria-label="Completion note" placeholder="Work completed (optional)" value={note} onChange={event => setNote(event.target.value)} /><Button disabled={busy} onClick={() => run(() => completeMaintenance(planned.id, note), 'Maintenance completion recorded.')}>Mark completed</Button></div>}
          </> : <Sub>Calendar scheduling needs a validated hour estimate. Review cycle-based predictions manually.</Sub>}
        </Card>
        <Card>
          <Heading>📋 Maintenance History</Heading>
          {history.length === 0 ? <Sub>No maintenance actions recorded yet.</Sub> : history.map(action => <div key={action.id} style={{ borderBottom: `1px solid ${T.border}`, padding: '12px 0', fontSize: '.75rem' }}>
            <strong>{action.action}</strong> · <Badge $tone={action.status === 'completed' ? 'planned' : action.priority}>{action.status}</Badge>
            <Sub>{dateLabel(action.scheduledFor)} · RUL at scheduling: {formatRul(action)} · {rulBasisLabel(action.rulBasis)}</Sub>
            {(action.history || []).map((event, index) => <Sub key={`${action.id}-${index}`}>{historyEventLabel(event)}</Sub>)}
          </div>)}
        </Card>
      </DetailGrid>
    </Page>;
  }
  return <Page>
    {error && <Notice role="alert">{error} <Button onClick={() => load()}>Retry</Button></Notice>}
    {message && <Notice role="status">{message}</Notice>}
    <Cards>
      <Card><Label>💰 Monthly Maintenance Budget</Label><Value>Not tracked</Value><Sub>No cost records in the maintenance API.</Sub></Card>
      <Card><Label>🛡️ Downtime Loss Avoided</Label><Value>Not measured</Value><Sub>Financial savings are illustrative business assumptions, not verified outcomes.</Sub></Card>
      <Card><Label>⚠️ High-Risk Machines</Label><Value $color={highRisk ? T.danger : T.text}>{highRisk}</Value><Sub>Based on current hour-based RUL recommendations.</Sub></Card>
    </Cards>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><Heading>{mId === 'overall' ? 'All Machines · Grouped by Line' : `Line ${String(mId).slice(-1)} Maintenance Schedule`}</Heading><Button onClick={() => downloadActions(actions)} disabled={!actions.length}>📤 Export CSV</Button></div>
    {!visible.length ? <Notice>No machines available for this view.</Notice> : <TableCard><Table><thead><tr><Th>Machine</Th><Th>Urgency</Th><Th>Next Scheduled</Th><Th>RUL / Health</Th><Th>Recommendation</Th><Th>Actions</Th></tr></thead><tbody>
      {visible.map(machine => {
        const planned = plannedFor(actions, machine.id);
        return <tr key={machine.id}><Td>{machine.name}</Td><Td><Badge $tone={machine.recommendation.priority}>{priorityLabel[machine.recommendation.priority] || machine.recommendation.priority}</Badge></Td><Td>{dateLabel(planned?.scheduledFor)}</Td><Td>{formatRul(machine.prediction)}<Sub>{healthLabel(machine)}</Sub><Sub>Degradation: {degradationLevel(machine.prediction?.degradation)}</Sub></Td><Td style={{ maxWidth: 220, color: T.sub }}>{machine.recommendation.summary}</Td><Td><Button onClick={() => navigate(`/${machine.id}/maintenance`)}>{planned ? 'Manage plan' : machine.recommendation.canSchedule ? 'Schedule' : 'Review'}</Button></Td></tr>;
      })}
    </tbody></Table></TableCard>}
  </Page>;
}
