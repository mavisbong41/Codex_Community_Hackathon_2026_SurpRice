import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import styled from 'styled-components';
import {
  CartesianGrid, Legend, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Icon } from '../components/ui/icons';
import {
  Button, Callout, Panel, PanelActions, PanelBody, PanelHeader, PanelMeta, PanelTitle, SourceTag,
  Stat, StatLabel, StatUnit, StatValue, Tag,
} from '../components/ui/kit';
import { SERIES, T } from '../styles/theme';
import { actions as scenarioActions, getAdvisorData } from '../data/mockAdvisorData';

const Page = styled.div`
  display: grid;
  gap: 12px;
  align-content: start;
`;

const Strip = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  border: 1px solid ${T.border};
  border-radius: 8px;
  background: ${T.surface};
  > * { padding: 10px 14px; border-right: 1px solid ${T.border}; }
  > *:last-child { border-right: none; }
`;

const Slider = styled.input`
  width: 160px;
  accent-color: ${T.accent};
`;

const ActionList = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 10px;
`;

const Action = styled.article`
  display: grid;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid ${T.border};
  border-radius: 6px;
  background: ${T.surfaceAlt};
  h3 { font-size: 13px; font-weight: 600; display: flex; gap: 6px; align-items: center; }
  p { font-size: 12.5px; color: ${T.sub}; line-height: 1.5; }
`;

const Meta = styled.div`
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 12px;
  color: ${T.muted};
`;

export default function AIAdvisor({ mId = 'overall' }) {
  const navigate = useNavigate();
  const [multiplier, setMultiplier] = useState(1.0);
  const [reviewed, setReviewed] = useState([]);
  const data = useMemo(() => getAdvisorData(multiplier), [multiplier]);

  const chartData = data.labels.map((label, i) => ({ name: label, capacity: data.capacity[i], demand: data.demand[i] }));
  const deficitDays = chartData.filter((d) => d.demand > d.capacity);
  const firstDeficit = deficitDays[0]?.name;
  const day15Gap = Math.round((data.demand[14] / data.capacity[14] - 1) * 100);

  return (
    <Page>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <SourceTag source="scenario" title="Fixed demand and capacity curves from a scripted planning scenario" />
        <span style={{ fontSize: 12, color: T.sub }}>
          Planning scenario with fixed, illustrative curves. Not connected to plant telemetry, orders or finance systems.
        </span>
      </div>

      <Strip role="group" aria-label="Scenario summary">
        <Stat>
          <StatLabel>Planned 30-day profit (assumed)</StatLabel>
          <StatValue>RM {data.kpi.profit30d.toLocaleString()}</StatValue>
        </Stat>
        <Stat>
          <StatLabel>Demand change applied</StatLabel>
          <StatValue>{multiplier >= 1 ? '+' : ''}{Math.round((multiplier - 1) * 100)}<StatUnit>%</StatUnit></StatValue>
        </Stat>
        <Stat>
          <StatLabel>Days demand exceeds capacity</StatLabel>
          <StatValue $color={deficitDays.length ? T.warning : T.success}>{deficitDays.length}<StatUnit>of 30</StatUnit></StatValue>
        </Stat>
        <Stat>
          <StatLabel>First deficit day</StatLabel>
          <StatValue>{firstDeficit || 'None'}</StatValue>
        </Stat>
        <Stat>
          <StatLabel>Day 15 demand vs capacity</StatLabel>
          <StatValue $color={day15Gap > 0 ? T.danger : T.text}>{day15Gap > 0 ? '+' : ''}{day15Gap}<StatUnit>%</StatUnit></StatValue>
        </Stat>
      </Strip>

      <Panel>
        <PanelHeader>
          <PanelTitle><Icon name="line" />Demand vs safe capacity</PanelTitle>
          <PanelMeta>next 30 days · units per day</PanelMeta>
          <PanelActions>
            <label htmlFor="demand-change" style={{ fontSize: 12, color: T.sub }}>Demand change</label>
            <Slider id="demand-change" type="range" min="0.8" max="1.5" step="0.05" value={multiplier}
              onChange={(e) => setMultiplier(parseFloat(e.target.value))}
              aria-valuetext={`${Math.round((multiplier - 1) * 100)} percent`} />
          </PanelActions>
        </PanelHeader>
        <PanelBody>
          <div style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer>
              <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={T.border} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: T.muted }} interval={2} />
                <YAxis tick={{ fontSize: 11, fill: T.muted }} width={40} />
                <Tooltip contentStyle={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: 6, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {deficitDays.length > 0 && (
                  <ReferenceArea x1={deficitDays[0].name} x2={deficitDays[deficitDays.length - 1].name}
                    fill={T.danger} fillOpacity={0.06} label={{ value: 'Deficit', position: 'insideTopRight', fontSize: 11, fill: T.danger }} />
                )}
                <Line type="monotone" dataKey="capacity" name="Safe capacity" stroke={SERIES[1]} strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="demand" name="Scenario demand" stroke={SERIES[2]} strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader>
          <PanelTitle><Icon name="advisor" />Scenario suggestions</PanelTitle>
          <PanelMeta>scripted for this scenario</PanelMeta>
        </PanelHeader>
        <PanelBody style={{ display: 'grid', gap: 10 }}>
          <Callout tone="info">
            These suggestions are fixed text for the demo scenario; costs and impacts are illustrative. Marking one as reviewed is not saved
            and does not create a work order. Real maintenance plans are on the Maintenance page.
          </Callout>
          <ActionList>
            {scenarioActions.map((action) => {
              const done = reviewed.includes(action.id);
              return (
                <Action key={action.id}>
                  <h3><Icon name={action.type === 'maintenance' ? 'wrench' : 'layers'} size={14} />{action.title}</h3>
                  <p>{action.description}</p>
                  <Meta><span>Cost (illustrative): {action.cost}</span><span>{action.impact}</span></Meta>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {done ? <Tag $tone="success"><Icon name="check" size={12} />Reviewed (this session)</Tag>
                      : <Button $size="sm" onClick={() => setReviewed((r) => [...r, action.id])}>Mark reviewed</Button>}
                    {action.type === 'maintenance' && (
                      <Button $size="sm" $variant="ghost" onClick={() => navigate(`/${mId}/maintenance`)}>Open maintenance plans</Button>
                    )}
                  </div>
                </Action>
              );
            })}
          </ActionList>
        </PanelBody>
      </Panel>
    </Page>
  );
}
