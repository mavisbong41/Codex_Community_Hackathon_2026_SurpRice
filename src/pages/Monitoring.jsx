import { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Icon } from '../components/ui/icons';
import {
  Button, Callout, KV, LoadingBlock, Panel, PanelActions, PanelBody, PanelHeader, PanelMeta, PanelTitle, SectionLabel, SourceTag,
  Stat, StatLabel, StatUnit, StatValue, StatusTag, Table, Tag,
} from '../components/ui/kit';
import { FONT, SERIES, STATUS_CONFIG, T } from '../styles/theme';
import { fetchDashboard } from '../services/backendApi';
import SimulationControl from '../components/workspace/SimulationControl';
import ApiErrorCallout from '../components/ui/ApiErrorCallout';
import { describeApiError, retryDelay } from '../services/apiErrors';
import { formatRul, formatRulMetric, isHourBasedRul, rulBasisLabel } from '../services/rulUnits';
import { baselineText, changePointText, degradationLevel, degradationText } from '../services/degradation';
import { assetLabel, parseAsset } from '../services/assetView';
import { useFactoryData } from '../context/FactoryData';

const Page = styled.div`
  display: grid;
  gap: 12px;
  align-content: start;
`;

const HeaderRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 8px;
  h2 { font-size: 15px; font-weight: 600; }
`;

const Kpis = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 8px;
  > div { padding: 10px 14px; border-right: 1px solid ${T.border}; }
  > div:last-child { border-right: none; }
`;

const Charts = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 1px;
  background: ${T.border};
  > div { background: ${T.surface}; padding: 10px 12px 4px; }
`;

const ChartHead = styled.div`
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 12px;
  color: ${T.sub};
  strong { color: ${T.text}; font-weight: 600; }
  .num { margin-left: auto; color: ${T.text}; }
`;

const TwoCol = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 12px;
`;

const FactorBar = styled.div`
  display: grid;
  grid-template-columns: 130px 1fr 36px;
  gap: 8px;
  align-items: center;
  font-size: 12px;
  color: ${T.sub};
  .track { height: 6px; background: ${T.surfaceSunk}; border-radius: 3px; overflow: hidden; }
  .fill { height: 100%; background: ${T.info}; border-radius: 3px; }
`;

const Para = styled.p`
  font-size: 12.5px;
  color: ${T.sub};
  line-height: 1.55;
`;

const CHANNELS = [
  { key: 'temp', label: 'Temperature', unit: '°C', color: SERIES[3] },
  { key: 'vibration', label: 'Vibration', unit: 'mm/s', color: SERIES[0] },
  { key: 'load', label: 'Load', unit: '%', color: SERIES[2] },
  { key: 'energy', label: 'Energy', unit: 'kWh', color: SERIES[1] },
];

function telemetrySourceId(mId) {
  const parsed = parseAsset(mId);
  if (parsed.kind === 'machine') return mId;
  return parsed.kind === 'line' ? `${parsed.lineId}-palletize` : 'line3-palletize';
}

function stateTone(state) {
  return state === 'Impaired' ? 'danger' : state === 'Watch' ? 'warning' : state === 'Healthy' ? 'success' : 'neutral';
}

function ChannelChart({ channel, rows, onset }) {
  const values = rows.map((r) => Number(r[channel.key])).filter(Number.isFinite);
  const latest = values.at(-1);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return (
    <div>
      <ChartHead>
        <strong>{channel.label}</strong><span>{channel.unit}</span>
        <span className="num" style={{ fontFamily: FONT.mono }}>{Number.isFinite(latest) ? latest.toFixed(2) : '—'} {channel.unit}</span>
      </ChartHead>
      <div style={{ height: 132 }}>
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 6, right: 6, bottom: 0, left: -12 }}>
            <CartesianGrid stroke={T.border} strokeDasharray="2 4" vertical={false} />
            <XAxis dataKey="time" tick={{ fontSize: 10, fill: T.muted }} interval="preserveStartEnd" minTickGap={28} tickLine={false} axisLine={{ stroke: T.border }} />
            <YAxis tick={{ fontSize: 10, fill: T.muted }} tickLine={false} axisLine={false} width={44}
              domain={[Math.floor(min * 0.98 * 10) / 10, Math.ceil(max * 1.02 * 10) / 10]} />
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, border: `1px solid ${T.border}` }}
              formatter={(v) => [`${Number(v).toFixed(2)} ${channel.unit}`, channel.label]} labelFormatter={(l) => `${l} UTC`} />
            {onset && <ReferenceArea x1={onset} x2={rows.at(-1)?.time} fill={T.warning} fillOpacity={0.07} />}
            {onset && <ReferenceLine x={onset} stroke={T.warning} strokeDasharray="3 3" />}
            <Line type="monotone" dataKey={channel.key} stroke={channel.color} strokeWidth={1.6} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default function Monitoring({ mId }) {
  const { machines, refresh } = useFactoryData();
  const [state, setState] = useState({ data: null, error: null, loadingFor: mId });
  const [reloadKey, setReloadKey] = useState(0);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchDashboard(mId, { signal: controller.signal })
      .then((data) => setState({ data, error: null, loadingFor: null, attempt: 0 }))
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setState((prev) => {
          const attempt = (prev.attempt || 0) + 1;
          const retryAt = describeApiError(err)?.retryable ? Date.now() + retryDelay(attempt - 1) : null;
          return { data: null, error: err, loadingFor: null, attempt, retryAt };
        });
      });
    return () => controller.abort();
  }, [mId, reloadKey]);

  // Retry transient failures (cold start, timeout, quota) automatically with back-off.
  const retryAt = state.error ? state.retryAt : null;
  useEffect(() => {
    if (!retryAt) return undefined;
    const timer = window.setTimeout(() => setReloadKey((k) => k + 1), Math.max(0, retryAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [retryAt]);

  const data = state.loadingFor === mId && state.data?.asset?.id !== mId && parseAsset(mId).kind === 'machine' ? null : state.data;
  const rows = useMemo(() => data?.telemetry || [], [data]);

  if (state.error) {
    return <ApiErrorCallout error={state.error} nextRetryAt={retryAt} onRetry={() => setReloadKey((k) => k + 1)} />;
  }
  if (!data) return <Panel><PanelBody><LoadingBlock label="Loading asset telemetry and prediction…" rows={4} /></PanelBody></Panel>;

  const { asset, prediction, modelReadiness } = data;
  const degradation = prediction.degradation;
  const onset = degradation?.detected && rows.some((r) => r.time === degradation.onset) ? degradation.onset : null;
  const latest = rows.at(-1) || {};
  const anomalies = rows.filter((r) => Number(r.anomaly)).length;
  const sourceId = telemetrySourceId(mId);
  const representative = sourceId !== mId;
  const validation = modelReadiness?.validation || {};

  return (
    <Page>
      <HeaderRow>
        <h2>{assetLabel(mId, machines)}</h2>
        <StatusTag status={asset.status} />
        <SourceTag source="synthetic" title="Generated demo telemetry and synthetic-data RUL model" />
        <span style={{ marginLeft: 'auto', fontSize: 12, color: T.muted }}>
          {rows.length} one-minute readings · {rows[0]?.time}–{latest.time} UTC
          {representative && <> · telemetry from <strong style={{ color: T.sub }}>{assetLabel(sourceId, machines)}, Line {sourceId.match(/line(\d)/)[1]}</strong> (representative)</>}
        </span>
      </HeaderRow>
      <SimulationControl onAdvanced={() => { setReloadKey((k) => k + 1); refresh(); }} />

      <Kpis>
        <Stat><StatLabel>Health score</StatLabel>
          <StatValue $color={STATUS_CONFIG[asset.status]?.color}>{asset.healthScore == null ? 'N/A' : asset.healthScore}{asset.healthScore != null && <StatUnit>/100</StatUnit>}</StatValue></Stat>
        <Stat><StatLabel>Remaining useful life</StatLabel>
          <StatValue>{formatRul(prediction)}</StatValue></Stat>
        <Stat><StatLabel>Sensor degradation</StatLabel>
          <div style={{ paddingTop: 3 }}><Tag $tone={stateTone(degradation?.level)}>{degradationLevel(degradation)}</Tag></div></Stat>
        {CHANNELS.map((c) => (
          <Stat key={c.key}><StatLabel>{c.label} (latest)</StatLabel>
            <StatValue $size="18px">{Number(latest[c.key]).toFixed(c.key === 'vibration' ? 2 : 1)}<StatUnit>{c.unit}</StatUnit></StatValue></Stat>
        ))}
        <Stat><StatLabel>Anomaly flags (60 min)</StatLabel><StatValue $size="18px" $color={anomalies ? T.warning : T.text}>{anomalies}</StatValue></Stat>
      </Kpis>

      <Panel>
        <PanelHeader>
          <PanelTitle><Icon name="dashboard" />Telemetry trend</PanelTitle>
          <PanelMeta>{representative ? `${assetLabel(sourceId, machines)} · ` : ''}last 60 minutes</PanelMeta>
          {onset && <PanelActions><Tag $tone="warning">Degradation onset {onset}</Tag></PanelActions>}
        </PanelHeader>
        <Charts>{CHANNELS.map((c) => <ChannelChart key={c.key} channel={c} rows={rows} onset={onset} />)}</Charts>
      </Panel>

      <TwoCol>
        <Panel>
          <PanelHeader><PanelTitle><Icon name="clock" />Remaining useful life</PanelTitle>
            <PanelActions><Tag $tone={stateTone(prediction.state)}>{prediction.state}</Tag></PanelActions></PanelHeader>
          <PanelBody style={{ display: 'grid', gap: 12 }}>
            <Stat><StatValue $size="26px">{formatRul(prediction)}</StatValue>
              <StatLabel>{rulBasisLabel(prediction.rulBasis)} · model {prediction.modelVersion}</StatLabel></Stat>
            <Para>{prediction.reason}</Para>
            {prediction.topFactors?.length > 0 && <div style={{ display: 'grid', gap: 6 }}>
              <SectionLabel>Largest feature contributions</SectionLabel>
              {prediction.topFactors.map((f) => (
                <FactorBar key={f.label}><span>{f.label}</span><div className="track"><div className="fill" style={{ width: `${f.impact}%` }} /></div>
                  <span className="num" style={{ textAlign: 'right' }}>{f.impact}%</span></FactorBar>
              ))}
            </div>}
            <KV>
              <dt>Model</dt><dd>{modelReadiness?.model}</dd>
              <dt>Validation</dt><dd>{validation.mae == null ? 'Not shown (prediction basis differs from the validated model)'
                : `MAE ${formatRulMetric(validation.mae, validation.unit)}, RMSE ${formatRulMetric(validation.rmse, validation.unit)}, R² ${validation.r2} — on synthetic data`}</dd>
              <dt>Confidence</dt><dd>{prediction.confidence == null ? 'N/A (uncalibrated)' : `${prediction.confidence}%`}</dd>
            </KV>
            {!isHourBasedRul(prediction) && <Callout tone="warning" title="Not schedulable">This estimate is not in validated operating hours, so no hour thresholds or schedules are derived from it.</Callout>}
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader><PanelTitle><Icon name="target" />Degradation evidence</PanelTitle>
            <PanelMeta>{degradation?.method}</PanelMeta></PanelHeader>
          <PanelBody style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Tag $tone={stateTone(degradation?.level)}>{degradationLevel(degradation)}</Tag>
              <span style={{ fontSize: 12, color: T.sub }}>{changePointText(prediction)}</span>
            </div>
            <Para>{degradationText(degradation)} {baselineText(degradation)}</Para>
            {degradation?.signals?.length > 0 && <Table aria-label="Per-signal detection evidence">
              <thead><tr><th>Signal</th><th className="num">Baseline</th><th className="num">Recent shift</th><th className="num">CUSUM</th><th>Alarm</th></tr></thead>
              <tbody>{degradation.signals.map((s) => (
                <tr key={s.signal}><td>{s.label}</td><td className="num">{s.baseline} {s.unit}</td>
                  <td className="num">{s.shift >= 0 ? '+' : ''}{s.shift} {s.unit}</td><td className="num">{s.statistic}</td>
                  <td>{s.alarm ? <Tag $tone="warning">Yes</Tag> : <Tag>No</Tag>}</td></tr>
              ))}</tbody>
            </Table>}
            {asset.healthyReference && <Para>Healthy reference: {asset.healthyReference.from?.slice(11, 16)}–{asset.healthyReference.to?.slice(11, 16)} UTC
              ({asset.healthyReference.source === 'demo_seed_known_healthy' ? 'demo seed period' : 'operator-confirmed'}).</Para>}
          </PanelBody>
        </Panel>
      </TwoCol>

      <Panel>
        <PanelHeader>
          <PanelTitle><Icon name="line" />Readings</PanelTitle>
          <PanelMeta>{rows.length} rows · source {sourceId}</PanelMeta>
          <PanelActions><Button $size="sm" $variant="ghost" aria-expanded={showTable} onClick={() => setShowTable((v) => !v)}>
            <Icon name={showTable ? 'chevronDown' : 'chevronRight'} size={12} />{showTable ? 'Hide table' : 'Show table'}</Button></PanelActions>
        </PanelHeader>
        {showTable && <div style={{ maxHeight: 320, overflow: 'auto' }}>
          <Table>
            <thead><tr><th>Time (UTC)</th><th className="num">Temp °C</th><th className="num">Vibration mm/s</th><th className="num">Load %</th><th className="num">Energy kWh</th><th className="num">Speed</th><th>Flag</th></tr></thead>
            <tbody>{[...rows].reverse().map((r) => (
              <tr key={r.ts}><td className="num" style={{ textAlign: 'left' }}>{r.time}</td><td className="num">{Number(r.temp).toFixed(1)}</td>
                <td className="num">{Number(r.vibration).toFixed(2)}</td><td className="num">{Number(r.load).toFixed(1)}</td>
                <td className="num">{Number(r.energy).toFixed(1)}</td><td className="num">{Number(r.speed).toFixed(2)}</td>
                <td>{Number(r.anomaly) ? <Tag $tone="warning">Anomaly</Tag> : ''}</td></tr>
            ))}</tbody>
          </Table>
        </div>}
      </Panel>
    </Page>
  );
}
