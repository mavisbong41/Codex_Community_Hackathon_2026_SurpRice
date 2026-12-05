// Editable plant figures shared by the planning tools. Shown read-only until "Edit" is pressed.
import { useState } from 'react';
import styled from 'styled-components';
import { LINE_IDS, MACHINE_TYPES } from '../../services/plantModel';
import { FONT, T } from '../../styles/theme';
import { Button, Panel, PanelActions, PanelBody, PanelHeader, PanelMeta, PanelTitle, Table, Tag } from '../ui/kit';
import { Icon } from '../ui/icons';

const PLANT_FIELDS = [
  ['hoursPerShift', 'Hours per shift', 'h'],
  ['shiftsPerDay', 'Shifts per day', ''],
  ['operatingDaysPerMonth', 'Operating days per month', 'days'],
  ['oeePct', 'Overall equipment effectiveness', '%'],
  ['millingYieldPct', 'Milling yield (rice out / paddy in)', '%'],
  ['operatorRatePerHour', 'Operator cost', 'RM/h'],
  ['tariffPerKwh', 'Electricity tariff', 'RM/kWh'],
  ['electricalCapacityKw', 'Site electrical capacity', 'kW'],
  ['monthlyOperatingProfit', 'Monthly operating profit (plant)', 'RM'],
];

const LINE_FIELDS = [['throughputKgH', 'Rated throughput', 'kg/h'], ['operators', 'Operators per shift', ''], ['powerKw', 'Average power draw', 'kW']];

const MACHINE_FIELDS = [
  ['price', 'Price', 'RM'], ['throughputKgH', 'Throughput', '+kg/h'], ['operators', 'Operators', '±'],
  ['powerKw', 'Power', '+kW'], ['profitPerMonth', 'Profit', 'RM/month'], ['trainingDays', 'Training', 'days'],
];

const LINE_LABEL = { line1: 'Line 1', line2: 'Line 2', line3: 'Line 3' };

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
  gap: 14px;
`;

const Cell = styled.input`
  width: 92px;
  height: 26px;
  padding: 0 6px;
  border: 1px solid ${T.borderStrong};
  border-radius: 4px;
  font: 12.5px ${FONT.mono};
  text-align: right;
  &:focus { outline: none; border-color: ${T.accent}; box-shadow: 0 0 0 2px ${T.accentL}; }
`;

const Unit = styled.span`color: ${T.muted}; font-size: 11.5px; margin-left: 4px;`;
const Caption = styled.div`font-size: 12px; font-weight: 600; color: ${T.text}; margin: 2px 0 6px;`;

const fmt = (v) => (Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 2 }));

function Value({ editing, value, onChange, label }) {
  if (!editing) return <span className="num">{fmt(value)}</span>;
  return <Cell type="number" step="any" aria-label={label} value={value} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />;
}

export default function PlantFigures({ assumptions, update, reset, usingDefaults, show = ['plant', 'lines', 'machines'] }) {
  const [editing, setEditing] = useState(false);
  const a = assumptions;
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle><Icon name="factory" />Plant figures</PanelTitle>
        {usingDefaults
          ? <Tag $tone="warning">Default figures, replace with your plant's</Tag>
          : <Tag $tone="accent">Your figures · saved in this browser</Tag>}
        <PanelActions>
          {!usingDefaults && <Button $size="sm" $variant="ghost" onClick={reset}>Restore defaults</Button>}
          <Button $size="sm" $variant={editing ? 'primary' : 'secondary'} onClick={() => setEditing((v) => !v)}>
            {editing ? 'Done' : 'Edit figures'}
          </Button>
        </PanelActions>
      </PanelHeader>
      <PanelBody>
        <PanelMeta style={{ display: 'block', marginBottom: 10 }}>
          Every result on this page is calculated from these figures. They are planning inputs, not plant measurements.
        </PanelMeta>
        <Grid>
          {show.includes('plant') && (
            <div>
              <Caption>Operation</Caption>
              <Table aria-label="Operation figures">
                <tbody>
                  {PLANT_FIELDS.map(([key, label, unit]) => (
                    <tr key={key}>
                      <td>{label}</td>
                      <td className="num"><Value editing={editing} label={label} value={a.plant[key]} onChange={(v) => update('plant', null, key, v)} /><Unit>{unit}</Unit></td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
          <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
            {show.includes('lines') && (
              <div>
                <Caption>Production lines</Caption>
                <Table aria-label="Production line figures">
                  <thead><tr><th>Line</th>{LINE_FIELDS.map(([k, l, u]) => <th key={k} className="num">{l}{u && ` (${u})`}</th>)}</tr></thead>
                  <tbody>
                    {LINE_IDS.map((id) => (
                      <tr key={id}>
                        <td>{LINE_LABEL[id]}</td>
                        {LINE_FIELDS.map(([k, l]) => (
                          <td key={k} className="num"><Value editing={editing} label={`${LINE_LABEL[id]} ${l}`} value={a.lines[id][k]} onChange={(v) => update('lines', id, k, v)} /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
            {show.includes('machines') && (
              <div>
                <Caption>Machine catalogue (per unit added)</Caption>
                <div style={{ overflowX: 'auto' }}>
                  <Table aria-label="Machine catalogue">
                    <thead><tr><th>Machine</th>{MACHINE_FIELDS.map(([k, l, u]) => <th key={k} className="num">{l} ({u})</th>)}</tr></thead>
                    <tbody>
                      {MACHINE_TYPES.map((id) => (
                        <tr key={id}>
                          <td>{a.machines[id].label}</td>
                          {MACHINE_FIELDS.map(([k, l]) => (
                            <td key={k} className="num"><Value editing={editing} label={`${a.machines[id].label} ${l}`} value={a.machines[id][k]} onChange={(v) => update('machines', id, k, v)} /></td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              </div>
            )}
          </div>
        </Grid>
      </PanelBody>
    </Panel>
  );
}
