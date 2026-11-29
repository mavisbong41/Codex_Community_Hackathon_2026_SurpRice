import { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import GlassCard from '../components/ui/GlassCard';
import { T } from '../styles/theme';
import { completeMaintenance, fetchBearingAsset, fetchBearingAssets, rescheduleMaintenance, scheduleBearingInspection } from '../services/backendApi';
import { bearingRulText, calibrationText, heldOutText, historySeries, isLive, sensorRows, sourceLabel, statusLabel, thresholdLine, warningLabel, warningTone } from '../services/bearingView';
import { dateLabel, historyEventLabel, todayIso } from '../services/maintenanceView';

const Page = styled.div`display:flex;flex-direction:column;gap:16px;width:100%;`;
const Grid = styled.div`display:grid;grid-template-columns:repeat(3,1fr);gap:16px;@media(max-width:900px){grid-template-columns:1fr;}`;
const Two = styled.div`display:grid;grid-template-columns:1fr 1fr;gap:16px;@media(max-width:900px){grid-template-columns:1fr;}`;
const Card = styled(GlassCard)`padding:16px 18px;`;
const Label = styled.div`font-size:.6rem;color:${T.muted};letter-spacing:.16em;text-transform:uppercase;font-weight:700;margin-bottom:8px;`;
const Value = styled.div`font-size:1.4rem;font-weight:300;color:${p => p.$color || T.text};`;
const Sub = styled.div`font-size:.72rem;color:${T.sub};margin-top:6px;line-height:1.5;`;
const Banner = styled(Card)`border-left:4px solid ${p => p.$live ? T.success : T.warning};font-size:.78rem;color:${T.text};`;
const Row = styled.div`display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid ${T.border};font-size:.74rem;color:${p => p.$muted ? T.muted : T.text};`;
const Button = styled.button`border:1px solid ${T.border};border-radius:8px;background:rgba(255,255,255,.6);color:${T.text};padding:8px 12px;cursor:pointer;font-size:.72rem;margin:3px 5px 3px 0;&:disabled{opacity:.45;cursor:not-allowed;}`;
const Input = styled.input`border:1px solid ${T.border};border-radius:8px;padding:8px;color:${T.text};background:white;font:inherit;`;
const Select = styled.select`border:1px solid ${T.border};border-radius:8px;padding:8px;font:inherit;`;
const Notice = styled(Card)`color:${T.sub};font-size:.8rem;`;
const priorityColor = { critical: T.danger, dueSoon: T.warning, planned: T.success, review: T.sub };
const toneColor = { warning: T.warning, ok: T.success, neutral: T.sub };

export default function BearingMonitor() {
  const [assets, setAssets] = useState(null);
  const [selectedId, setSelectedId] = useState('');
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ date: '', confirmed: false, note: '', message: '', rescheduleDate: '' });

  useEffect(() => {
    const controller = new AbortController();
    fetchBearingAssets({ signal: controller.signal })
      .then(list => { setAssets(list); if (list.length) setSelectedId(current => current || list[0].id); })
      .catch(err => { if (err.name !== 'AbortError') setError(err.message); });
    return () => controller.abort();
  }, []);

  const loadAsset = useCallback(async (id, signal) => {
    if (!id) return;
    try {
      setAsset(await fetchBearingAsset(id, { signal }));
      setError('');
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadAsset(selectedId, controller.signal);
    return () => controller.abort();
  }, [selectedId, loadAsset]);

  async function run(operation, message) {
    setBusy(true); setError('');
    try {
      await operation();
      await loadAsset(selectedId);
      setForm({ date: '', confirmed: false, note: '', message, rescheduleDate: '' });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (error && !assets) return <Page><Notice role="alert">{error}</Notice></Page>;
  if (!assets) return <Page><Notice role="status">Loading measured bearing assets…</Notice></Page>;
  if (!assets.length) {
    return <Page><Notice>No measured bearing assets have been imported. Replay recorded XJTU-SY data with
      <code> backend/replay_bearing.py</code> (see README).</Notice></Page>;
  }
  if (!asset) return <Page><Notice role="status">Loading asset…</Notice></Page>;

  const prediction = asset.prediction || {};
  const recommendation = asset.recommendation || {};
  const planned = (asset.actions || []).find(action => action.status === 'planned');
  const series = historySeries(asset.history);
  const evidence = asset.degradationEvidence || {};
  const threshold = thresholdLine(evidence);

  return <Page>
    {error && <Notice role="alert">{error}</Notice>}
    {form.message && <Notice role="status">{form.message}</Notice>}
    <Banner $live={isLive(asset.dataSource)}>
      <strong>{sourceLabel(asset.dataSource)}.</strong>{' '}
      {asset.sourceDataset?.bearing ? `XJTU-SY ${asset.sourceDataset.bearing}, ` : ''}{asset.bearingType} on the {asset.testRig}.
      {' '}This is a laboratory bearing, not a measured rice-factory machine{isLive(asset.dataSource) ? '' : ', and recordings are replayed from files rather than streamed live'}.
      {assets.length > 1 && <div style={{ marginTop: 8 }}><Select aria-label="Bearing asset" value={selectedId} onChange={e => setSelectedId(e.target.value)}>
        {assets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Select></div>}
    </Banner>
    <Grid>
      <Card>
        <Label>Vibration evidence (measured)</Label>
        <Value $color={toneColor[warningTone(evidence)]}>{warningLabel(evidence)}</Value>
        {evidence.baseline && <>
          <Sub>Healthy baseline (recordings {evidence.baseline.fromRecordings.join('–')}): RMS {evidence.baseline.hRmsG.toFixed(3)} g horizontal, {evidence.baseline.vRmsG.toFixed(3)} g vertical.</Sub>
          <Sub>Latest recording {evidence.current.sequence}: RMS {evidence.current.hRmsG.toFixed(3)} g horizontal, {evidence.current.vRmsG.toFixed(3)} g vertical · HI {evidence.currentHi}× · trend {evidence.trendLogHiPerRecording >= 0 ? '+' : ''}{evidence.trendLogHiPerRecording} log-HI per recording (last 30).</Sub>
          {evidence.firstAlarmMinute != null && <Sub>Warning since test-minute {evidence.firstAlarmMinute}; condition held in {Math.round((evidence.persistence || 0) * 100)}% of recordings since.</Sub>}
        </>}
        <Sub>Rule: {evidence.rule || '—'} · provisional, not a validated operating limit.</Sub>
        <Sub>{heldOutText(evidence.heldOutEvaluation)}</Sub>
      </Card>
      <Card>
        <Label>Statistical lifetime baseline (not a vibration prediction)</Label>
        <Value style={{ fontSize: '1.1rem' }} $color={T.sub}>{bearingRulText(prediction)}</Value>
        <Sub>{statusLabel(prediction.status)} · {asset.records} recordings ingested (1 per minute){prediction.elapsedMinutes != null ? ` · ${prediction.elapsedMinutes} test-minutes elapsed` : ''}</Sub>
        <Sub>{prediction.summary}</Sub>
        <Sub>Model {asset.model?.version || '—'} ({asset.model?.selected || '—'}), trained on {(asset.model?.trainingBearings || []).join(', ') || '—'}. Unit: accelerated-test minutes; never converted to factory hours.</Sub>
      </Card>
      <Card>
        <Label>Operating condition and calibration</Label>
        <Value style={{ fontSize: '1rem' }}>Condition {asset.operatingCondition.id}: {asset.operatingCondition.rpm} rpm, {asset.operatingCondition.radialLoadKN} kN</Value>
        <Sub>{calibrationText(asset.calibration)}</Sub>
        <Sub>{asset.calibration?.note}</Sub>
      </Card>
    </Grid>
    <Two>
      <Card>
        <Label>Health indicator: RMS relative to own baseline (measured)</Label>
        {series.length ? <div style={{ width: '100%', height: 240 }}>
          <ResponsiveContainer>
            <LineChart data={series} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={T.border} />
              <XAxis dataKey="minute" tick={{ fontSize: 10 }} label={{ value: 'test-minutes', position: 'insideBottom', offset: -2, fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {threshold != null && <ReferenceLine y={threshold} stroke={T.warning} strokeDasharray="4 4" label={{ value: `provisional warning threshold ${threshold}×`, fontSize: 9, position: 'insideTopLeft' }} />}
              {evidence.firstAlarmMinute != null && <ReferenceLine x={evidence.firstAlarmMinute} stroke={T.danger} strokeDasharray="2 2" label={{ value: 'warning', fontSize: 9, position: 'top' }} />}
              <Line type="monotone" dataKey="horizontal" stroke="#1748c8" dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="vertical" stroke="#059669" dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div> : <Sub>Needs at least 10 recordings to establish the baseline.</Sub>}
      </Card>
      <Card>
        <Label>Sensor compatibility</Label>
        {sensorRows(asset.sensors).map(row => <Row key={row.key} $muted={!row.available}>
          <span>{row.available ? '✅' : '⛔'} {row.label}</span><span>{row.detail}</span>
        </Row>)}
      </Card>
    </Two>
    <Two>
      <Card>
        <Label>Inspection recommendation (from vibration evidence)</Label>
        <Value style={{ fontSize: '1rem' }} $color={priorityColor[recommendation.priority]}>{recommendation.priority || 'review'}</Value>
        <Sub>{recommendation.summary}</Sub>
        {recommendation.canSchedule && !planned && <div style={{ marginTop: 12 }}>
          <Sub>{recommendation.inspectionRecommended ? 'Record the recommended inspection.' : 'Record a manual inspection (no active warning).'} Choose the date yourself; it is never derived from the lifetime baseline.</Sub>
          <Input type="date" aria-label="Inspection date" min={todayIso()} value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
          <label style={{ display: 'block', fontSize: '.72rem', margin: '8px 0' }}>
            <input type="checkbox" checked={form.confirmed} onChange={e => setForm({ ...form, confirmed: e.target.checked })} />{' '}
            I confirm this inspection date after reviewing the vibration evidence.
          </label>
          <Input aria-label="Inspection note" placeholder="Note (optional)" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} />
          <Button disabled={busy || !form.date || !form.confirmed} onClick={() => run(
            () => scheduleBearingInspection(asset.id, form.date, form.confirmed, form.note), 'Inspection recorded.')}>Record inspection</Button>
        </div>}
        {planned && <div style={{ marginTop: 12 }}>
          <Sub>Planned inspection: {dateLabel(planned.scheduledFor)} (operator-chosen date)</Sub>
          <Input type="date" aria-label="New inspection date" min={todayIso()} value={form.rescheduleDate} onChange={e => setForm({ ...form, rescheduleDate: e.target.value })} />
          <Button disabled={busy || !form.rescheduleDate} onClick={() => run(() => rescheduleMaintenance(planned.id, form.rescheduleDate), 'Inspection rescheduled.')}>Reschedule</Button>
          <Input aria-label="Completion note" placeholder="Findings (optional)" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} />
          <Button disabled={busy} onClick={() => run(() => completeMaintenance(planned.id, form.note), 'Inspection completed and recorded.')}>Mark completed</Button>
        </div>}
      </Card>
      <Card>
        <Label>Inspection history</Label>
        {(asset.actions || []).length === 0 ? <Sub>No inspections recorded for this bearing.</Sub> : asset.actions.map(action => <div key={action.id} style={{ borderBottom: `1px solid ${T.border}`, padding: '10px 0', fontSize: '.74rem' }}>
          <strong>{action.action}</strong> · {action.status}
          <Sub>{dateLabel(action.scheduledFor)} (operator-chosen) · trigger: {action.trigger === 'vibration_warning' ? 'provisional vibration warning' : 'manual'}
            {action.evidenceAtScheduling?.currentHi != null ? ` · HI ${action.evidenceAtScheduling.currentHi}× at scheduling` : ''}</Sub>
          {(action.history || []).map((event, index) => <Sub key={`${action.id}-${index}`}>{historyEventLabel(event)}</Sub>)}
        </div>)}
      </Card>
    </Two>
  </Page>;
}
