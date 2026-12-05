// Machine investment: what adding machines would change, calculated from the plant figures, with the floor-space
// check taken from where the machine was placed in the 3D twin.
import { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { LINE_IDS, MACHINE_TYPES, investment } from '../services/plantModel';
import { parseAsset } from '../services/assetView';
import { T } from '../styles/theme';
import {
  Button, Field, KV, Panel, PanelBody, PanelHeader, PanelMeta, PanelTitle, Select, Stat, StatLabel, StatUnit, StatValue,
  Table, Tag, TextInput,
} from '../components/ui/kit';
import { Icon } from '../components/ui/icons';

const LANE_Z = { line1: -4.6, line2: 0, line3: 4.6 };
const LINE_LABEL = { plant: 'Whole plant', line1: 'Line 1', line2: 'Line 2', line3: 'Line 3' };

const Layout = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(400px, 100%), 1fr));
  gap: 12px;
  align-items: start;
`;

const Choice = styled.tr`
  cursor: pointer;
  td { background: ${(p) => (p.$active ? T.accentL : 'transparent')}; }
  &:hover td { background: ${(p) => (p.$active ? T.accentL : '#F9FAFC')}; }
`;

const Stats = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid ${T.border};
  margin-bottom: 12px;
`;

const rm = (v) => `RM ${Math.round(v).toLocaleString()}`;
const num = (v, d = 0) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const signed = (v, d = 0, unit = '') => (Math.abs(v) < 10 ** -d / 2 ? '—' : `${v > 0 ? '+' : '−'}${num(Math.abs(v), d)}${unit}`);

function nearestLine(z) {
  return LINE_IDS.reduce((best, id) => (Math.abs(LANE_Z[id] - z) < Math.abs(LANE_Z[best] - z) ? id : best), 'line1');
}

function CheckRow({ name, ok, state, detail }) {
  const tone = ok === true ? 'success' : ok === false ? 'danger' : 'warning';
  return (
    <tr>
      <td>{name}</td>
      <td><Tag $tone={tone}>{state}</Tag></td>
      <td style={{ color: T.sub }}>{detail}</td>
    </tr>
  );
}

export default function MachineInvestment({ mId, assumptions, onNewMachineSelect, placement }) {
  const a = assumptions;
  const defaultScope = parseAsset(mId).lineId || 'plant';
  const [machineType, setMachineType] = useState(null);
  const [scope, setScope] = useState(defaultScope);
  const [qty, setQty] = useState(1);

  useEffect(() => { setScope(defaultScope); }, [defaultScope]);
  useEffect(() => () => onNewMachineSelect?.(null), [onNewMachineSelect]);

  const choose = (id) => {
    setMachineType(id);
    onNewMachineSelect?.(id);
  };

  const units = Math.min(20, Math.max(1, Math.round(Number(qty) || 1)));
  const result = useMemo(() => (machineType ? investment(a, machineType, units, scope) : null), [a, machineType, units, scope]);
  const placed = placement?.machineType === machineType ? placement?.placed : null;

  const rows = result && [
    ['Rated throughput', `${num(result.before.throughputKgH)} kg/h`, `${num(result.after.throughputKgH)} kg/h`, signed(result.after.throughputKgH - result.before.throughputKgH, 0, ' kg/h')],
    ['Monthly output', `${num(result.before.monthlyOutputT)} t`, `${num(result.after.monthlyOutputT)} t`, signed(result.after.monthlyOutputT - result.before.monthlyOutputT, 0, ' t')],
    ['Operators per shift', num(result.before.operators), num(result.after.operators), signed(result.after.operators - result.before.operators)],
    ['Average power draw', `${num(result.before.powerKw)} kW`, `${num(result.after.powerKw)} kW`, signed(result.after.powerKw - result.before.powerKw, 0, ' kW')],
    ['Energy per tonne', `${num(result.before.energyKwhPerT, 1)} kWh/t`, `${num(result.after.energyKwhPerT, 1)} kWh/t`, signed(result.after.energyKwhPerT - result.before.energyKwhPerT, 1, ' kWh/t')],
    ['Monthly operating profit', rm(result.before.monthlyOperatingProfit), rm(result.after.monthlyOperatingProfit), signed(result.monthlyGain, 0).replace(/^([+−])/, '$1RM ')],
  ];

  return (
    <Layout>
      <Panel>
        <PanelHeader><PanelTitle><Icon name="plus" />Proposed investment</PanelTitle></PanelHeader>
        <PanelBody style={{ display: 'grid', gap: 12 }}>
          <Table aria-label="Machine type">
            <thead><tr><th>Machine</th><th>Process</th><th className="num">Price</th><th className="num">+kg/h</th><th className="num">Operators</th></tr></thead>
            <tbody>
              {MACHINE_TYPES.map((id) => {
                const m = a.machines[id];
                return (
                  <Choice key={id} $active={machineType === id} onClick={() => choose(id)} aria-selected={machineType === id}>
                    <td><label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                      <input type="radio" name="machine-type" checked={machineType === id} onChange={() => choose(id)} />{m.label}
                    </label></td>
                    <td style={{ color: T.sub }}>{m.process}</td>
                    <td className="num">{rm(m.price)}</td>
                    <td className="num">{signed(m.throughputKgH)}</td>
                    <td className="num">{signed(m.operators)}</td>
                  </Choice>
                );
              })}
            </tbody>
          </Table>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 10 }}>
            <Field>Install on
              <Select value={scope} onChange={(e) => setScope(e.target.value)}>
                {['plant', ...LINE_IDS].map((id) => <option key={id} value={id}>{LINE_LABEL[id]}</option>)}
              </Select>
            </Field>
            <Field>Units
              <TextInput type="number" min={1} max={20} value={qty} onChange={(e) => setQty(e.target.value)} />
            </Field>
          </div>
          {machineType
            ? <PanelMeta>Place the {a.machines[machineType].label.toLowerCase()} in the 3D twin: green spots have room for its full footprint.</PanelMeta>
            : <PanelMeta>Choose a machine type to see its effect and place it in the 3D twin.</PanelMeta>}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader>
          <PanelTitle><Icon name="simulate" />Result</PanelTitle>
          {result && <PanelMeta>{units} × {result.machine.label} · {LINE_LABEL[scope]}</PanelMeta>}
          {result && <Button $size="sm" $variant="ghost" style={{ marginLeft: 'auto' }} onClick={() => choose(null)}>Clear</Button>}
        </PanelHeader>
        <PanelBody>
          {!result ? (
            <PanelMeta>No machine chosen.</PanelMeta>
          ) : (
            <>
              <Stats>
                <Stat><StatLabel>Capital cost</StatLabel><StatValue>{rm(result.capex)}</StatValue></Stat>
                <Stat><StatLabel>Operating profit change</StatLabel>
                  <StatValue $color={result.monthlyGain >= 0 ? T.success : T.danger}>{signed(result.monthlyGain).replace(/^([+−])/, '$1RM ')}<StatUnit>/month</StatUnit></StatValue></Stat>
                <Stat><StatLabel>Simple payback</StatLabel>
                  <StatValue>{result.paybackMonths == null ? 'None' : num(result.paybackMonths, 1)}{result.paybackMonths != null && <StatUnit>months</StatUnit>}</StatValue></Stat>
              </Stats>

              <Table aria-label="Current versus with the new machines">
                <thead><tr><th>Measure</th><th className="num">Current</th><th className="num">After</th><th className="num">Change</th></tr></thead>
                <tbody>{rows.map(([label, b, af, d]) => <tr key={label}><td>{label}</td><td className="num">{b}</td><td className="num">{af}</td><td className="num">{d}</td></tr>)}</tbody>
              </Table>

              <div style={{ fontSize: 12, fontWeight: 600, margin: '14px 0 6px' }}>Site checks</div>
              <Table aria-label="Site checks">
                <tbody>
                  <CheckRow name="Floor space" ok={placed ? true : null} state={placed ? 'Placed' : 'Not placed'}
                    detail={placed
                      ? `x ${placed[0].toFixed(2)} m, z ${placed[1].toFixed(2)} m, beside ${LINE_LABEL[nearestLine(placed[1])]}, with 20 cm clearance${units > 1 ? ' (one unit placed; check room for the others)' : ''}`
                      : 'Click a green spot in the 3D twin to confirm room for the footprint.'} />
                  <CheckRow name="Electrical capacity" ok={result.power.ok} state={result.power.ok ? 'Within capacity' : 'Over capacity'}
                    detail={`${num(result.power.plantAfterKw)} kW of ${num(result.power.capacityKw)} kW site supply (${result.power.ok ? `${num(result.power.headroomKw)} kW spare` : `${num(-result.power.headroomKw)} kW short`})`} />
                  <CheckRow name="Operator training" ok={result.trainingDays <= 1 ? true : null} state={`${result.trainingDays} day${result.trainingDays === 1 ? '' : 's'}`}
                    detail="Before the machine runs unsupervised." />
                </tbody>
              </Table>

              <KV style={{ marginTop: 12 }} $cols="140px 1fr">
                <dt>Basis</dt>
                <dd style={{ color: T.sub }}>Plant figures below × {units} unit{units > 1 ? 's' : ''}. Payback = capital cost ÷ monthly profit change, before financing and maintenance.</dd>
              </KV>
            </>
          )}
        </PanelBody>
      </Panel>
    </Layout>
  );
}
