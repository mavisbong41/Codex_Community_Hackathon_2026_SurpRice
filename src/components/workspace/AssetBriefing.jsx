import { useState } from 'react';
import styled from 'styled-components';
import { Icon } from '../ui/icons';
import { Button, IconButton, KV, PanelActions, PanelHeader, PanelTitle, SegmentButton, Segmented, SourceTag, Tag } from '../ui/kit';
import { T } from '../../styles/theme';
import { formatRul, rulBasisLabel } from '../../services/rulUnits';
import { degradationLevel } from '../../services/degradation';
import { telemetryTrend } from '../../services/briefing';

// Rule-based briefing assembled from backend data for the selected asset. No language model is involved:
// every sentence is a template filled with values the API returned.
const Wrap = styled.section`
  border-top: 1px solid ${T.border};
  background: ${T.surface};
  max-height: 48%;
  display: flex;
  flex-direction: column;
  min-height: 0;
`;

const Body = styled.div`
  overflow: auto;
  padding: 10px 14px 12px;
  display: grid;
  gap: 8px;
  font-size: 12.5px;
  color: ${T.sub};
  line-height: 1.5;
  p strong { color: ${T.text}; font-weight: 600; }
`;

const TOPICS = [['status', 'Why this status'], ['trend', 'Trend'], ['maintenance', 'Maintenance']];

function StatusTopic({ data }) {
  const p = data.prediction || {};
  return <>
    <p>{p.reason}</p>
    <KV>
      <dt>RUL</dt><dd className="num">{formatRul(p)}</dd>
      <dt>Basis</dt><dd>{rulBasisLabel(p.rulBasis)} · {p.modelVersion}</dd>
      <dt>Degradation</dt><dd>{degradationLevel(p.degradation)}</dd>
    </KV>
    {p.topFactors?.length > 0 && <p>Largest model factors: {p.topFactors.map((f) => `${f.label} (${f.impact})`).join(', ')}.
      Factor scores are relative contributions within this prediction, not probabilities.</p>}
    {p.degradation?.summary && <p>{p.degradation.summary}</p>}
  </>;
}

function TrendTopic({ data }) {
  const rows = data.telemetry || [];
  const trend = telemetryTrend(rows);
  if (!trend.length) return <p>Not enough readings in the current window to describe a trend.</p>;
  return <>
    <p>Mean of the first 10 versus the last 10 of {rows.length} one-minute readings ({rows[0]?.time}–{rows[rows.length - 1]?.time} UTC).</p>
    <KV>
      {trend.map((t) => <span key={t.key} style={{ display: 'contents' }}>
        <dt>{t.label}</dt>
        <dd className="num">{t.start.toFixed(2)} → {t.end.toFixed(2)} {t.unit} ({t.change >= 0 ? '+' : ''}{t.change.toFixed(2)}{t.pct == null ? '' : `, ${t.pct >= 0 ? '+' : ''}${t.pct.toFixed(1)}%`})</dd>
      </span>)}
    </KV>
  </>;
}

function MaintenanceTopic({ machine, onOpenPlan }) {
  if (!machine) return <p>Select a single machine to see its maintenance recommendation.</p>;
  const rec = machine.recommendation || {};
  return <>
    <p>{rec.summary}</p>
    <p>Priority: <strong>{rec.priority || 'unknown'}</strong>. Dates are chosen and confirmed by an operator on the Maintenance page; this briefing does not schedule anything.</p>
    <div><Button $size="sm" onClick={onOpenPlan}>Open maintenance plan</Button></div>
  </>;
}

export default function AssetBriefing({ data, machine, error, onOpenPlan, onClose }) {
  const [topic, setTopic] = useState('status');
  return (
    <Wrap aria-label="Asset briefing">
      <PanelHeader>
        <PanelTitle><Icon name="chat" />Briefing</PanelTitle>
        <Tag title="Fixed templates filled with backend values; no language model">Rule-based</Tag>
        <PanelActions>
          <SourceTag source="synthetic" title="Built from synthetic demo telemetry and the demo RUL model" />
          <IconButton aria-label="Close briefing" title="Close briefing" onClick={onClose}><Icon name="close" /></IconButton>
        </PanelActions>
      </PanelHeader>
      <Body>
        <Segmented role="tablist" aria-label="Briefing topic">
          {TOPICS.map(([key, label]) => (
            <SegmentButton key={key} role="tab" $active={topic === key} onClick={() => setTopic(key)}>{label}</SegmentButton>
          ))}
        </Segmented>
        {error ? <p role="alert">Briefing unavailable: {error}</p>
          : !data ? <p>Loading asset data…</p>
            : topic === 'status' ? <StatusTopic data={data} />
              : topic === 'trend' ? <TrendTopic data={data} />
                : <MaintenanceTopic machine={machine} onOpenPlan={onOpenPlan} />}
      </Body>
    </Wrap>
  );
}
