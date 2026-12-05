// Production planner: how long an order takes on the chosen lines and what it costs to run, calculated from the plant
// figures. Line health comes from the system's own machine status, so a line with a critical machine is flagged.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import styled from 'styled-components';
import { useFactoryData } from '../context/FactoryData';
import { LINE_IDS, productionPlan } from '../services/plantModel';
import { lineStatus } from '../services/assetView';
import { FONT, T } from '../styles/theme';
import {
  Button, Callout, Field, Panel, PanelBody, PanelHeader, PanelMeta, PanelTitle, SegmentButton, Segmented, Stat, StatLabel,
  StatUnit, StatValue, StatusTag, Tag, TextInput,
} from '../components/ui/kit';

const LINE_LABEL = { line1: 'Line 1', line2: 'Line 2', line3: 'Line 3' };

const Lines = styled.div`
  display: grid;
  border: 1px solid ${T.border};
  border-radius: 6px;
`;

const LineRow = styled.label`
  display: grid;
  grid-template-columns: 18px 1fr auto auto;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  font-size: 13px;
  cursor: pointer;
  & + & { border-top: 1px solid ${T.border}; }
  .n { font-family: ${FONT.mono}; font-size: 12.5px; color: ${T.sub}; min-width: 84px; text-align: right; }
`;

const Stats = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
`;

const List = styled.div`
  display: grid;
  margin-top: 14px;
  border-top: 1px solid ${T.border};
`;

const Item = styled.div`
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid ${T.border};
  font-size: 13px;
  > span:first-child { color: ${T.sub}; }
  > span:last-child { font-family: ${FONT.mono}; font-variant-numeric: tabular-nums; }
`;

const Note = styled.p`margin: 12px 0 0; font-size: 12px; color: ${T.muted};`;

const num = (v, d = 0) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const rm = (v) => `RM ${num(v)}`;

export default function ProductionPlanner({ assumptions }) {
  const a = assumptions;
  const navigate = useNavigate();
  const { machines } = useFactoryData();
  const [targetKg, setTargetKg] = useState('');
  const [deadline, setDeadline] = useState('');
  const [shifts, setShifts] = useState(a.plant.shiftsPerDay);
  const [lineIds, setLineIds] = useState(LINE_IDS);

  const statuses = Object.fromEntries(LINE_IDS.map((id) => [id, lineStatus(machines, id)]));
  const flagged = lineIds.filter((id) => statuses[id] === 'emergency' || statuses[id] === 'warning');
  const target = Number(targetKg);
  const plan = useMemo(
    () => productionPlan(a, { targetKg: target, lineIds, shiftsPerDay: shifts, deadlineDays: Number(deadline) || 0 }),
    [a, target, lineIds, shifts, deadline],
  );
  const toggle = (id) => setLineIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : LINE_IDS.filter((x) => prev.includes(x) || x === id)));

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Panel>
        <PanelHeader><PanelTitle>Order</PanelTitle></PanelHeader>
        <PanelBody style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
            <Field>Milled rice (kg)
              <TextInput type="number" min={0} inputMode="numeric" placeholder="e.g. 250000" value={targetKg} onChange={(e) => setTargetKg(e.target.value)} />
            </Field>
            <Field>Deadline in days (optional)
              <TextInput type="number" min={0} placeholder="e.g. 7" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Field>
          </div>
          <Field as="div">Shifts per day
            <Segmented role="group" aria-label="Shifts per day">
              {[1, 2, 3].map((n) => <SegmentButton key={n} $active={shifts === n} onClick={() => setShifts(n)}>{n} · {n * a.plant.hoursPerShift} h</SegmentButton>)}
            </Segmented>
          </Field>
          <Field as="div">Lines
            <Lines>
              {LINE_IDS.map((id) => (
                <LineRow key={id}>
                  <input type="checkbox" checked={lineIds.includes(id)} onChange={() => toggle(id)} />
                  <span>{LINE_LABEL[id]}</span>
                  <StatusTag status={statuses[id]} />
                  <span className="n">{num(a.lines[id].throughputKgH)} kg/h</span>
                </LineRow>
              ))}
            </Lines>
          </Field>
          {flagged.length > 0 && (
            <Callout tone="warning" title={`${flagged.map((id) => LINE_LABEL[id]).join(', ')} ${flagged.length > 1 ? 'have' : 'has'} machines needing attention`}>
              The plan assumes these lines run at full rate.{' '}
              <Button $size="sm" $variant="ghost" onClick={() => navigate(`/${flagged[0]}/maintenance`)}>Open maintenance</Button>
            </Callout>
          )}
        </PanelBody>
      </Panel>

      {lineIds.length > 0 && plan ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Plan</PanelTitle>
            {plan.meetsDeadline != null && (
              <Tag $tone={plan.meetsDeadline ? 'success' : 'danger'} style={{ marginLeft: 'auto' }}>
                {plan.meetsDeadline ? `On time · ${plan.slackDays} day${plan.slackDays === 1 ? '' : 's'} spare` : `Late by ${-plan.slackDays} day${plan.slackDays === -1 ? '' : 's'}`}
              </Tag>
            )}
          </PanelHeader>
          <PanelBody>
            <Stats>
              <Stat><StatLabel>Days</StatLabel><StatValue>{plan.days}</StatValue></Stat>
              <Stat><StatLabel>Run time</StatLabel><StatValue>{num(plan.runHours, 1)}<StatUnit>h</StatUnit></StatValue></Stat>
              <Stat><StatLabel>Running cost</StatLabel><StatValue>{rm(plan.totalCost)}</StatValue></Stat>
            </Stats>
            <List>
              <Item><span>Paddy needed</span><span>{num(plan.paddyKg)} kg</span></Item>
              <Item><span>Labour</span><span>{rm(plan.labourCost)}</span></Item>
              <Item><span>Electricity</span><span>{rm(plan.energyCost)}</span></Item>
              <Item><span>Cost per tonne</span><span>{rm(plan.costPerT)}</span></Item>
            </List>
            <Note>
              {num(plan.throughputKgH)} kg/h × {a.plant.oeePct}% OEE = {num(plan.effectiveKgH)} kg/h, {plan.hoursPerDay} h a day.
              Excludes paddy purchase, packaging and maintenance downtime.
            </Note>
          </PanelBody>
        </Panel>
      ) : (
        <PanelMeta style={{ padding: '0 2px' }}>{lineIds.length ? 'Enter how much milled rice to produce.' : 'Select at least one line.'}</PanelMeta>
      )}
    </div>
  );
}
