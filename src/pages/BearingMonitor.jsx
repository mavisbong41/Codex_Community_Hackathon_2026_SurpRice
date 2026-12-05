import { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Icon } from '../components/ui/icons';
import PermissionGate from '../components/ui/PermissionGate';
import ApiErrorCallout from '../components/ui/ApiErrorCallout';
import {
  Button, Callout, EmptyState, Field, KV, LoadingBlock, Panel, PanelActions, PanelBody, PanelHeader, PanelMeta, PanelTitle,
  SectionLabel, Select, SourceTag, Stat, StatLabel, StatUnit, StatValue, Table, Tag, TextInput,
} from '../components/ui/kit';
import { FONT, SERIES, T } from '../styles/theme';
import { completeMaintenance, fetchBearingAsset, fetchBearingAssets, rescheduleMaintenance, scheduleBearingInspection } from '../services/backendApi';
import { bearingRulText, calibrationText, heldOutText, historySeries, isLive, sensorRows, statusLabel, thresholdLine, warningLabel } from '../services/bearingView';
import { dateLabel, historyEventLabel, todayIso } from '../services/maintenanceView';
import { useFactoryData } from '../context/FactoryData';

const Page = styled.div`
  display: grid;
  gap: 12px;
  align-content: start;
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-left: 3px solid ${T.accent};
  border-radius: 8px;
  h2 { font-size: 15px; font-weight: 600; }
  p { flex-basis: 100%; font-size: 12px; color: ${T.sub}; }
`;

const Grid2 = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
  gap: 12px;
  align-items: start;
`;

const Grid3 = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 12px;
  align-items: start;
`;

const Para = styled.p`
  font-size: 12.5px;
  color: ${T.sub};
  line-height: 1.55;
`;

const WarningBanner = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 6px;
  background: ${(p) => (p.$warn ? T.warningL : p.$ok ? T.successL : T.surfaceAlt)};
  border: 1px solid ${(p) => (p.$warn ? 'rgba(184,110,5,.35)' : p.$ok ? 'rgba(29,138,87,.3)' : T.border)};
  color: ${(p) => (p.$warn ? T.warning : p.$ok ? T.success : T.sub)};
  strong { font-size: 14px; font-weight: 600; }
  span { color: ${T.sub}; font-size: 12px; }
`;

const ChartsRow = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 1px;
  background: ${T.border};
  > div { background: ${T.surface}; padding: 10px 12px 6px; }
`;

const ChartTitle = styled.div`
  font-size: 12px;
  color: ${T.sub};
  margin-bottom: 4px;
  strong { color: ${T.text}; font-weight: 600; }
`;

const tooltipStyle = { fontSize: 12, borderRadius: 6, border: `1px solid ${T.border}` };

function MeasuredChart({ title, unit, data, keys, threshold, alarm }) {
  return (
    <div>
      <ChartTitle><strong>{title}</strong> · {unit}</ChartTitle>
      <div style={{ height: 190 }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: -10 }}>
            <CartesianGrid stroke={T.border} strokeDasharray="2 4" vertical={false} />
            <XAxis dataKey="minute" tick={{ fontSize: 10, fill: T.muted }} tickLine={false} axisLine={{ stroke: T.border }}
              label={{ value: 'test-minute', position: 'insideBottomRight', offset: -2, fontSize: 10, fill: T.muted }} />
            <YAxis tick={{ fontSize: 10, fill: T.muted }} tickLine={false} axisLine={false} width={44} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(m) => `Test-minute ${m}`}
              formatter={(v, name) => [`${Number(v).toFixed(3)} ${unit}`, name]} />
            <Legend wrapperStyle={{ fontSize: 11 }} iconType="plainline" />
            {threshold != null && <ReferenceLine y={threshold} stroke={T.warning} strokeDasharray="4 4"
              label={{ value: `provisional threshold ${threshold}×`, fontSize: 10, fill: T.warning, position: 'insideTopLeft' }} />}
            {alarm != null && <ReferenceLine x={alarm} stroke={T.danger} strokeDasharray="2 2"
              label={{ value: 'warning', fontSize: 10, fill: T.danger, position: 'top' }} />}
            {keys.map((k, i) => <Line key={k.key} type="monotone" dataKey={k.key} name={k.label} stroke={SERIES[i === 0 ? 0 : 1]}
              strokeWidth={1.5} dot={false} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// Credit for the measured recordings, as stored with the asset when it was imported.
function DatasetAttribution({ source }) {
  return (
    <p style={{ fontSize: 12, color: T.muted }}>
      Data: {source.name}{source.providers ? `, ${source.providers}` : ''}
      {source.bearing ? ` (${source.bearing})` : ''}.{' '}
      {source.citation && <>Cite: {source.citation}. </>}
      {source.license && <>Licence: {source.licenseUrl
        ? <a href={source.licenseUrl} target="_blank" rel="noreferrer">{source.license}</a> : source.license}. </>}
      {source.url && <a href={source.url} target="_blank" rel="noreferrer">Dataset source</a>}
      {source.modifications && <> · {source.modifications}</>}
    </p>
  );
}

export default function BearingMonitor() {
  const { refresh: refreshShared } = useFactoryData();
  const [assets, setAssets] = useState(null);
  const [selectedId, setSelectedId] = useState('');
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState('');
  const [listError, setListError] = useState(null);
  const [listKey, setListKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ date: '', confirmed: false, note: '', message: '', rescheduleDate: '' });

  useEffect(() => {
    const controller = new AbortController();
    fetchBearingAssets({ signal: controller.signal })
      .then((list) => { setAssets(list); setListError(null); if (list.length) setSelectedId((current) => current || list[0].id); })
      .catch((err) => { if (err.name !== 'AbortError') setListError(err); });
    return () => controller.abort();
  }, [listKey]);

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
      const result = await operation();
      await loadAsset(selectedId);
      refreshShared();
      setForm({ date: '', confirmed: false, note: '', message: result?.sandbox ? `${message} Saved in your private guest sandbox (expires in 24 hours).` : message, rescheduleDate: '' });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (listError && !assets) return <ApiErrorCallout error={listError} onRetry={() => setListKey((k) => k + 1)} />;
  if (!assets) return <Panel><PanelBody><LoadingBlock label="Loading measured bearing assets…" /></PanelBody></Panel>;
  if (!assets.length) {
    return <Panel><EmptyState icon="bearing" title="No measured bearing assets imported">
      No XJTU-SY recordings have been imported into this deployment yet. An administrator can replay recordings obtained from
      the dataset authors with <code>backend/replay_bearing.py</code> (see docs/DEPLOYMENT.md). Nothing here is simulated, and no
      data is shown until real recordings are imported.
    </EmptyState></Panel>;
  }
  if (!asset) return <Panel><PanelBody><LoadingBlock label="Loading asset…" /></PanelBody></Panel>;

  const prediction = asset.prediction || {};
  const recommendation = asset.recommendation || {};
  const planned = (asset.actions || []).find((action) => action.status === 'planned');
  const evidence = asset.degradationEvidence || {};
  const threshold = thresholdLine(evidence);
  const hiSeries = historySeries(asset.history);
  const rmsSeries = (asset.history || []).map((p) => ({ minute: p.elapsedMinutes, horizontal: p.hRms, vertical: p.vRms }));
  const kurtSeries = (asset.history || []).map((p) => ({ minute: p.elapsedMinutes, horizontal: p.hKurtosis, vertical: p.vKurtosis }));
  const warn = evidence.status === 'warning';
  const axes = [{ key: 'horizontal', label: 'Horizontal' }, { key: 'vertical', label: 'Vertical' }];

  return (
    <Page>
      {error && <Callout tone="danger" role="alert" title="Request failed">{error}</Callout>}
      {form.message && <Callout tone="success" role="status">{form.message}</Callout>}

      <Header>
        <h2>{asset.sourceDataset?.bearing ? `XJTU-SY ${asset.sourceDataset.bearing}` : asset.name}</h2>
        <SourceTag source={isLive(asset.dataSource) ? 'live' : 'measured'} />
        {!isLive(asset.dataSource) && <Tag $tone="neutral"><Icon name="clock" size={12} />Historical replay · not live</Tag>}
        <Tag>Condition {asset.operatingCondition.id}: {asset.operatingCondition.rpm} rpm · {asset.operatingCondition.radialLoadKN} kN</Tag>
        <span className="num" style={{ fontSize: 12, color: T.muted }}>{asset.records} recordings · 1 per minute</span>
        {assets.length > 1 && <Select aria-label="Bearing asset" style={{ marginLeft: 'auto', width: 'auto' }} value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}>{assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}
        <p>{asset.bearingType} on the {asset.testRig}. A laboratory accelerated-life test bearing, not a rice-factory machine.</p>
        {asset.sourceDataset && <DatasetAttribution source={asset.sourceDataset} />}
      </Header>

      <Grid2>
        <Panel>
          <PanelHeader><PanelTitle><Icon name="target" />Vibration evidence</PanelTitle><PanelMeta>measured · {evidence.detectorVersion}</PanelMeta></PanelHeader>
          <PanelBody style={{ display: 'grid', gap: 12 }}>
            <WarningBanner $warn={warn} $ok={evidence.status === 'no_warning'} role="status">
              <Icon name={warn ? 'alert' : evidence.status === 'no_warning' ? 'check' : 'info'} />
              <div><strong>{warningLabel(evidence)}</strong>
                {evidence.firstAlarmMinute != null && <span> · since test-minute {evidence.firstAlarmMinute}, condition held in {Math.round((evidence.persistence || 0) * 100)}% of recordings since</span>}</div>
            </WarningBanner>
            {evidence.baseline && <Table aria-label="Baseline versus latest RMS">
              <thead><tr><th>Axis</th><th className="num">Baseline RMS</th><th className="num">Latest RMS</th><th className="num">Ratio</th></tr></thead>
              <tbody>
                <tr><td>Horizontal</td><td className="num">{evidence.baseline.hRmsG.toFixed(3)} g</td><td className="num">{evidence.current.hRmsG.toFixed(3)} g</td>
                  <td className="num">{(evidence.current.hRmsG / evidence.baseline.hRmsG).toFixed(2)}×</td></tr>
                <tr><td>Vertical</td><td className="num">{evidence.baseline.vRmsG.toFixed(3)} g</td><td className="num">{evidence.current.vRmsG.toFixed(3)} g</td>
                  <td className="num">{(evidence.current.vRmsG / evidence.baseline.vRmsG).toFixed(2)}×</td></tr>
              </tbody>
            </Table>}
            {evidence.baseline && <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
              <Stat><StatLabel>Health indicator (worst axis)</StatLabel><StatValue $color={warn ? T.warning : T.text}>{evidence.currentHi}<StatUnit>×</StatUnit></StatValue></Stat>
              <Stat><StatLabel>Trend, last 30 recordings</StatLabel><StatValue $size="18px">{evidence.trendLogHiPerRecording >= 0 ? '+' : ''}{evidence.trendLogHiPerRecording}<StatUnit>log-HI / rec</StatUnit></StatValue></Stat>
              <Stat><StatLabel>Baseline recordings</StatLabel><StatValue $size="18px">{evidence.baseline.fromRecordings.join('–')}</StatValue></Stat>
            </div>}
            <KV>
              <dt>Rule</dt><dd>{evidence.rule || '—'} <Tag $tone="warning" style={{ marginLeft: 4 }}>Provisional</Tag></dd>
              <dt>Validated limit</dt><dd>No. Selected on {evidence.selectedOn?.length ?? '—'} other laboratory bearings.</dd>
            </KV>
            <Para>{heldOutText(evidence.heldOutEvaluation)}</Para>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader><PanelTitle><Icon name="wrench" />Inspection</PanelTitle>
            <PanelActions>{recommendation.inspectionRecommended ? <Tag $tone="warning">Inspection recommended</Tag> : <Tag>No recommendation</Tag>}</PanelActions></PanelHeader>
          <PanelBody style={{ display: 'grid', gap: 12 }}>
            <Para>{recommendation.summary}</Para>
            <PermissionGate permission="maintenance:write" sandboxPermission="sandbox:maintenance" action="record, reschedule or complete inspections">
            {recommendation.canSchedule && !planned && <form style={{ display: 'grid', gap: 8 }} onSubmit={(e) => {
              e.preventDefault();
              run(() => scheduleBearingInspection(asset.id, form.date, form.confirmed, form.note), 'Inspection recorded.');
            }}>
              <SectionLabel>{recommendation.inspectionRecommended ? 'Record the recommended inspection' : 'Record a manual inspection'}</SectionLabel>
              <div style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: 8 }}>
                <Field>Inspection date<TextInput type="date" aria-label="Inspection date" min={todayIso()} value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
                <Field>Note<TextInput aria-label="Inspection note" placeholder="Optional" value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
              </div>
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: T.sub }}>
                <input type="checkbox" checked={form.confirmed} onChange={(e) => setForm({ ...form, confirmed: e.target.checked })} style={{ marginTop: 2 }} />
                I confirm this date after reviewing the vibration evidence. It is my decision and is not derived from the lifetime baseline.
              </label>
              <div><Button type="submit" $variant="primary" disabled={busy || !form.date || !form.confirmed}>Record inspection</Button></div>
            </form>}
            {planned && <div style={{ display: 'grid', gap: 8 }}>
              <SectionLabel>Planned inspection</SectionLabel>
              <Para><strong style={{ color: T.text }}>{dateLabel(planned.scheduledFor)}</strong> · operator-chosen · trigger {planned.trigger === 'vibration_warning' ? 'provisional vibration warning' : 'manual'}</Para>
              <div style={{ display: 'grid', gridTemplateColumns: '170px auto', gap: 8, alignItems: 'end' }}>
                <Field>New date<TextInput type="date" aria-label="New inspection date" min={todayIso()} value={form.rescheduleDate}
                  onChange={(e) => setForm({ ...form, rescheduleDate: e.target.value })} /></Field>
                <div><Button disabled={busy || !form.rescheduleDate} onClick={() => run(() => rescheduleMaintenance(planned.id, form.rescheduleDate), 'Inspection rescheduled.')}>Reschedule</Button></div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'end' }}>
                <Field>Findings<TextInput aria-label="Completion note" placeholder="Optional" value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
                <Button disabled={busy} onClick={() => run(() => completeMaintenance(planned.id, form.note), 'Inspection completed and recorded.')}>
                  <Icon name="check" size={14} />Mark completed</Button>
              </div>
            </div>}
            </PermissionGate>
          </PanelBody>
        </Panel>
      </Grid2>

      <Panel>
        <PanelHeader><PanelTitle><Icon name="dashboard" />Measured vibration</PanelTitle>
          <PanelMeta>{asset.sensors?.measured?.vibration_horizontal?.samplingHz / 1000} kHz accelerometers · one 1.28 s recording per minute</PanelMeta></PanelHeader>
        {hiSeries.length ? <ChartsRow>
          <MeasuredChart title="Health indicator" unit="× own baseline" data={hiSeries} keys={axes} threshold={threshold} alarm={evidence.firstAlarmMinute} />
          <MeasuredChart title="RMS" unit="g" data={rmsSeries} keys={axes} alarm={evidence.firstAlarmMinute} />
          <MeasuredChart title="Kurtosis" unit="(impulsiveness)" data={kurtSeries} keys={axes} alarm={evidence.firstAlarmMinute} />
        </ChartsRow> : <PanelBody><Para>Needs at least 10 recordings to establish the healthy baseline.</Para></PanelBody>}
      </Panel>

      <Grid3>
        <Panel style={{ background: T.surfaceAlt }}>
          <PanelHeader><PanelTitle><Icon name="clock" />Statistical lifetime baseline</PanelTitle><Tag $tone="neutral">Not a vibration prediction</Tag></PanelHeader>
          <PanelBody style={{ display: 'grid', gap: 8 }}>
            <StatValue $size="18px" $color={T.sub}>{bearingRulText(prediction)}</StatValue>
            <Para>{statusLabel(prediction.status)}. {prediction.summary}</Para>
            <Para style={{ fontFamily: FONT.mono, fontSize: 11.5 }}>{asset.model?.version} · {asset.model?.selected} · trained on {(asset.model?.trainingBearings || []).join(', ')}</Para>
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader><PanelTitle><Icon name="layers" />Sensors and calibration</PanelTitle></PanelHeader>
          <Table>
            <tbody>{sensorRows(asset.sensors).map((row) => (
              <tr key={row.key}><td style={{ color: row.available ? T.text : T.muted }}>{row.label}</td>
                <td>{row.available ? <Tag $tone="success">Measured</Tag> : <Tag>Unavailable</Tag>}</td>
                <td style={{ color: T.sub, fontSize: 12 }}>{row.available ? row.detail : 'Not measured in this dataset'}</td></tr>
            ))}</tbody>
          </Table>
          <PanelBody><Para>{calibrationText(asset.calibration)}. {asset.calibration?.note}</Para></PanelBody>
        </Panel>
        <Panel>
          <PanelHeader><PanelTitle><Icon name="line" />Inspection history</PanelTitle></PanelHeader>
          <PanelBody style={{ display: 'grid', gap: 10 }}>
            {(asset.actions || []).length === 0 ? <Para>No inspections recorded for this bearing.</Para> : asset.actions.map((action) => (
              <div key={action.id} style={{ display: 'grid', gap: 4, paddingBottom: 8, borderBottom: `1px solid ${T.border}` }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 12.5, fontWeight: 600 }}>{action.action}</strong>
                  <Tag $tone={action.status === 'completed' ? 'success' : 'accent'}>{action.status}</Tag>{action.sandbox && <Tag $tone="warning" title={`Private guest record, expires ${action.expiresAt}`}>Sandbox</Tag>}
                  {action.trigger === 'vibration_warning' ? <Tag $tone="warning">Warning</Tag> : <Tag>Manual</Tag>}
                </div>
                <Para>{dateLabel(action.scheduledFor)} (operator-chosen){action.evidenceAtScheduling?.currentHi != null ? ` · HI ${action.evidenceAtScheduling.currentHi}× at scheduling` : ''}</Para>
                {(action.history || []).map((event, i) => <Para key={`${action.id}-${i}`} style={{ fontSize: 12 }}>{historyEventLabel(event)}</Para>)}
              </div>
            ))}
          </PanelBody>
        </Panel>
      </Grid3>
    </Page>
  );
}
