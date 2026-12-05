// Production planner: how long an order takes on the chosen lines and what it costs to run, calculated from the plant
// figures. Line health comes from the system's own machine status, so a line with a critical machine is flagged.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import styled from 'styled-components';
import { useFactoryData } from '../context/FactoryData';
import { LINE_IDS, productionPlan } from '../services/plantModel';
import { lineStatus } from '../services/assetView';
import { T } from '../styles/theme';
import {
  Button, Callout, Field, KV, Panel, PanelBody, PanelHeader, PanelMeta, PanelTitle, SegmentButton, Segmented, Stat,
  StatLabel, StatUnit, StatValue, StatusTag, Table, Tag, TextInput,
} from '../components/ui/kit';
import { Icon } from '../components/ui/icons';

const LINE_LABEL = { line1: 'Line 1', line2: 'Line 2', line3: 'Line 3' };

const Layout = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(400px, 100%), 1fr));
  gap: 12px;
  align-items: start;
`;

const Stats = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid ${T.border};
  margin-bottom: 12px;
`;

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
    <Layout>
      <Panel>
        <PanelHeader><PanelTitle><Icon name="clock" />Order</PanelTitle></PanelHeader>
        <PanelBody style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field>Milled rice to produce (kg)
              <TextInput type="number" min={0} inputMode="numeric" placeholder="e.g. 250000" value={targetKg} onChange={(e) => setTargetKg(e.target.value)} />
            </Field>
            <Field>Deadline (days from start, optional)
              <TextInput type="number" min={0} placeholder="e.g. 7" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Field>
          </div>
          <Field as="div">Shifts per day
            <Segmented role="group" aria-label="Shifts per day">
              {[1, 2, 3].map((n) => <SegmentButton key={n} $active={shifts === n} onClick={() => setShifts(n)}>{n} shift{n > 1 ? 's' : ''} · {n * a.plant.hoursPerShift} h</SegmentButton>)}
            </Segmented>
          </Field>
          <Table aria-label="Lines to run">
            <thead><tr><th>Run</th><th>Line</th><th>Machine status</th><th className="num">Rated kg/h</th><th className="num">Operators</th></tr></thead>
            <tbody>
              {LINE_IDS.map((id) => (
                <tr key={id}>
                  <td><input type="checkbox" aria-label={`Run ${LINE_LABEL[id]}`} checked={lineIds.includes(id)} onChange={() => toggle(id)} /></td>
                  <td>{LINE_LABEL[id]}</td>
                  <td><StatusTag status={statuses[id]} /></td>
                  <td className="num">{num(a.lines[id].throughputKgH)}</td>
                  <td className="num">{a.lines[id].operators}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          {flagged.length > 0 && (
            <Callout tone="warning" title={`${flagged.map((id) => LINE_LABEL[id]).join(', ')} ${flagged.length > 1 ? 'have' : 'has'} machines needing attention`}>
              The plan assumes rated throughput. Check the maintenance plan before committing these lines.{' '}
              <Button $size="sm" $variant="ghost" onClick={() => navigate(`/${flagged[0]}/maintenance`)}>Open maintenance</Button>
            </Callout>
          )}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader>
          <PanelTitle><Icon name="simulate" />Plan</PanelTitle>
          {plan && <PanelMeta>{num(target)} kg on {lineIds.map((id) => LINE_LABEL[id].replace('Line ', 'L')).join(' + ')} · {shifts} shift{shifts > 1 ? 's' : ''}/day</PanelMeta>}
          {plan?.meetsDeadline != null && (
            <Tag $tone={plan.meetsDeadline ? 'success' : 'danger'} style={{ marginLeft: 'auto' }}>
              {plan.meetsDeadline ? `Meets deadline · ${plan.slackDays} day${plan.slackDays === 1 ? '' : 's'} spare` : `Misses deadline by ${-plan.slackDays} day${plan.slackDays === -1 ? '' : 's'}`}
            </Tag>
          )}
        </PanelHeader>
        <PanelBody>
          {!lineIds.length ? <PanelMeta>Select at least one line.</PanelMeta>
            : !plan ? <PanelMeta>Enter the amount of milled rice to produce.</PanelMeta> : (
              <>
                <Stats>
                  <Stat><StatLabel>Production days</StatLabel><StatValue>{plan.days}<StatUnit>days</StatUnit></StatValue></Stat>
                  <Stat><StatLabel>Run time</StatLabel><StatValue>{num(plan.runHours, 1)}<StatUnit>h</StatUnit></StatValue></Stat>
                  <Stat><StatLabel>Running cost</StatLabel><StatValue>{rm(plan.totalCost)}</StatValue></Stat>
                </Stats>
                <Table aria-label="Plan detail">
                  <tbody>
                    <tr><td>Effective throughput</td><td className="num">{num(plan.effectiveKgH)} kg/h</td><td style={{ color: T.sub }}>{num(plan.throughputKgH)} kg/h rated × {a.plant.oeePct}% OEE</td></tr>
                    <tr><td>Paddy required</td><td className="num">{num(plan.paddyKg)} kg</td><td style={{ color: T.sub }}>at {a.plant.millingYieldPct}% milling yield</td></tr>
                    <tr><td>Operator-hours</td><td className="num">{num(plan.operatorHours)} h</td><td style={{ color: T.sub }}>{plan.operators} operators × run time</td></tr>
                    <tr><td>Labour cost</td><td className="num">{rm(plan.labourCost)}</td><td style={{ color: T.sub }}>at RM {a.plant.operatorRatePerHour}/operator-hour</td></tr>
                    <tr><td>Energy</td><td className="num">{num(plan.energyKwh)} kWh</td><td style={{ color: T.sub }}>{num(plan.powerKw)} kW × run time</td></tr>
                    <tr><td>Energy cost</td><td className="num">{rm(plan.energyCost)}</td><td style={{ color: T.sub }}>at RM {a.plant.tariffPerKwh}/kWh</td></tr>
                    <tr><td>Running cost per tonne</td><td className="num">{rm(plan.costPerT)}</td><td style={{ color: T.sub }}>labour and energy only</td></tr>
                  </tbody>
                </Table>
                <KV style={{ marginTop: 12 }} $cols="140px 1fr">
                  <dt>Basis</dt>
                  <dd style={{ color: T.sub }}>Days = run time ÷ {plan.hoursPerDay} h per day, rounded up. Excludes paddy purchase, packaging, downtime for maintenance and changeovers.</dd>
                </KV>
              </>
            )}
        </PanelBody>
      </Panel>
    </Layout>
  );
}
