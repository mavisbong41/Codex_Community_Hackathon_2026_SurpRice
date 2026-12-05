// Machine investment: what adding machines would change, calculated from the plant figures, with the floor-space
// check taken from where the machine was placed in the 3D twin.
import { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { LINE_IDS, MACHINE_TYPES, investment } from '../services/plantModel';
import { parseAsset } from '../services/assetView';
import { FONT, T } from '../styles/theme';
import {
  Button, Field, Panel, PanelBody, PanelHeader, PanelMeta, PanelTitle, Select, Stat, StatLabel, StatUnit, StatValue, TextInput,
} from '../components/ui/kit';

const LANE_Z = { line1: -4.6, line2: 0, line3: 4.6 };
const LINE_LABEL = { plant: 'Whole plant', line1: 'Line 1', line2: 'Line 2', line3: 'Line 3' };

const Options = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr));
  gap: 8px;
`;

const Option = styled.button.attrs({ type: 'button' })`
  display: grid;
  gap: 2px;
  text-align: left;
  padding: 9px 11px;
  background: ${(p) => (p.$active ? T.accentL : T.surface)};
  border: 1px solid ${(p) => (p.$active ? T.accent : T.border)};
  border-radius: 6px;
  cursor: pointer;
  font: inherit;
  &:hover { border-color: ${(p) => (p.$active ? T.accent : T.borderStrong)}; }
  strong { font-size: 13px; font-weight: 600; color: ${T.text}; }
  span { font-size: 12px; color: ${T.sub}; }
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

const Line = styled.div`
  display: grid;
  grid-template-columns: 140px 1fr;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid ${T.border};
  font-size: 13px;
  > span:first-child { color: ${T.sub}; }
  .n { font-family: ${FONT.mono}; font-variant-numeric: tabular-nums; }
`;

const Check = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 7px;
  &::before {
    content: '';
    width: 7px; height: 7px; border-radius: 50%; flex: none;
    background: ${(p) => (p.$ok === true ? T.success : p.$ok === false ? T.danger : T.warning)};
  }
`;

const Note = styled.p`margin: 12px 0 0; font-size: 12px; color: ${T.muted};`;

const rm = (v) => `RM ${Math.round(v).toLocaleString()}`;
const num = (v, d = 0) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const signedRm = (v) => (Math.round(v) === 0 ? 'RM 0' : `${v > 0 ? '+' : '−'}RM ${num(Math.abs(v))}`);

function nearestLine(z) {
  return LINE_IDS.reduce((best, id) => (Math.abs(LANE_Z[id] - z) < Math.abs(LANE_Z[best] - z) ? id : best), 'line1');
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

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Panel>
        <PanelHeader><PanelTitle>Add a machine</PanelTitle></PanelHeader>
        <PanelBody style={{ display: 'grid', gap: 12 }}>
          <Options role="radiogroup" aria-label="Machine type">
            {MACHINE_TYPES.map((id) => {
              const m = a.machines[id];
              return (
                <Option key={id} role="radio" aria-checked={machineType === id} $active={machineType === id} onClick={() => choose(id)}>
                  <strong>{m.label}</strong>
                  <span>{rm(m.price)} · +{num(m.throughputKgH)} kg/h</span>
                </Option>
              );
            })}
          </Options>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px', gap: 10 }}>
            <Field>Install on
              <Select value={scope} onChange={(e) => setScope(e.target.value)}>
                {['plant', ...LINE_IDS].map((id) => <option key={id} value={id}>{LINE_LABEL[id]}</option>)}
              </Select>
            </Field>
            <Field>Units
              <TextInput type="number" min={1} max={20} value={qty} onChange={(e) => setQty(e.target.value)} />
            </Field>
          </div>
        </PanelBody>
      </Panel>

      {result ? (
        <Panel>
          <PanelHeader>
            <PanelTitle>Result</PanelTitle>
            <PanelMeta>{units} × {result.machine.label} · {LINE_LABEL[scope]}</PanelMeta>
            <Button $size="sm" $variant="ghost" style={{ marginLeft: 'auto' }} onClick={() => choose(null)}>Clear</Button>
          </PanelHeader>
          <PanelBody>
            <Stats>
              <Stat><StatLabel>Cost</StatLabel><StatValue>{rm(result.capex)}</StatValue></Stat>
              <Stat><StatLabel>Profit change</StatLabel>
                <StatValue $color={result.monthlyGain >= 0 ? T.success : T.danger}>{signedRm(result.monthlyGain)}<StatUnit>/mo</StatUnit></StatValue></Stat>
              <Stat><StatLabel>Payback</StatLabel>
                <StatValue>{result.paybackMonths == null ? 'None' : num(result.paybackMonths, 1)}{result.paybackMonths != null && <StatUnit>months</StatUnit>}</StatValue></Stat>
            </Stats>

            <List>
              <Line><span>Monthly output</span><span className="n">{num(result.before.monthlyOutputT)} → {num(result.after.monthlyOutputT)} t</span></Line>
              <Line><span>Operators per shift</span><span className="n">{num(result.before.operators)} → {num(result.after.operators)}</span></Line>
              <Line><span>Operating profit</span><span className="n">{rm(result.before.monthlyOperatingProfit)} → {rm(result.after.monthlyOperatingProfit)} /mo</span></Line>
              <Line>
                <span>Floor space</span>
                <Check $ok={placed ? true : null}>
                  {placed ? `Placed beside ${LINE_LABEL[nearestLine(placed[1])]}, 20 cm clearance` : 'Not placed yet: click a green spot in the 3D twin'}
                </Check>
              </Line>
              <Line>
                <span>Electricity</span>
                <Check $ok={result.power.ok}>
                  {num(result.power.plantAfterKw)} of {num(result.power.capacityKw)} kW{result.power.ok ? '' : ` (${num(-result.power.headroomKw)} kW short)`}
                </Check>
              </Line>
              <Line>
                <span>Training</span>
                <Check $ok={result.trainingDays <= 1 ? true : null}>{result.trainingDays} day{result.trainingDays === 1 ? '' : 's'} before unsupervised use</Check>
              </Line>
            </List>
            <Note>Calculated from the plant figures. Payback = cost ÷ monthly profit change, before financing and maintenance.</Note>
          </PanelBody>
        </Panel>
      ) : (
        <PanelMeta style={{ padding: '0 2px' }}>Choose a machine to see the cost, payback and whether it fits.</PanelMeta>
      )}
    </div>
  );
}
