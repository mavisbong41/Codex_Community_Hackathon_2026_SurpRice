// Plant figures behind the planning tools: a one-line summary on the page, edited in a dialog.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import { LINE_IDS, MACHINE_TYPES } from '../../services/plantModel';
import { FONT, T } from '../../styles/theme';
import { Button, SegmentButton, Segmented, Tag } from '../ui/kit';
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
  ['monthlyOperatingProfit', 'Monthly operating profit', 'RM'],
];
const LINE_FIELDS = [['throughputKgH', 'Rated throughput', 'kg/h'], ['operators', 'Operators per shift', ''], ['powerKw', 'Average power', 'kW']];
const MACHINE_FIELDS = [
  ['price', 'Price', 'RM'], ['throughputKgH', 'Capacity added', 'kg/h'], ['operators', 'Operator change', 'per shift'],
  ['powerKw', 'Extra power', 'kW'], ['profitPerMonth', 'Profit added', 'RM/month'], ['trainingDays', 'Operator training', 'days'],
];
const LINE_LABEL = { line1: 'Line 1', line2: 'Line 2', line3: 'Line 3' };

const Bar = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 6px;
  font-size: 12.5px;
  color: ${T.sub};
`;

const Overlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(19, 32, 51, .32);
  display: grid;
  place-items: center;
  padding: 24px;
`;

const Dialog = styled.div`
  width: min(560px, 100%);
  max-height: calc(100vh - 48px);
  display: flex;
  flex-direction: column;
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 8px;
  box-shadow: 0 12px 32px rgba(19, 32, 51, .16);
`;

const Head = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px 10px;
  h2 { margin: 0; font-size: 15px; font-weight: 600; color: ${T.text}; }
`;

const Body = styled.div`
  padding: 6px 16px 16px;
  overflow-y: auto;
  display: grid;
  gap: 14px;
`;

const Foot = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid ${T.border};
  font-size: 12px;
  color: ${T.muted};
`;

const Rows = styled.div`display: grid;`;

const Row = styled.label`
  display: grid;
  grid-template-columns: 1fr 120px 64px;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px solid ${T.border};
  font-size: 13px;
  color: ${T.text};
  &:last-child { border-bottom: 0; }
  span.unit { color: ${T.muted}; font-size: 12px; }
`;

const Input = styled.input`
  height: 30px;
  padding: 0 8px;
  border: 1px solid ${T.borderStrong};
  border-radius: 5px;
  font: 13px ${FONT.mono};
  text-align: right;
  &:focus { outline: none; border-color: ${T.accent}; box-shadow: 0 0 0 2px ${T.accentL}; }
`;

const Sub = styled.div`font-size: 12px; font-weight: 600; color: ${T.text}; margin: 4px 0 -4px;`;

function NumberRow({ label, unit, value, onChange }) {
  return (
    <Row>
      <span>{label}</span>
      <Input type="number" step="any" value={value} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
      <span className="unit">{unit}</span>
    </Row>
  );
}

function Editor({ assumptions: a, update, reset, usingDefaults, onClose, show }) {
  const tabs = [['plant', 'Operation'], ['lines', 'Lines'], ['machines', 'Machines']].filter(([id]) => show.includes(id));
  const [tab, setTab] = useState(tabs[0][0]);
  const [machine, setMachine] = useState(MACHINE_TYPES[0]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <Overlay onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <Dialog role="dialog" aria-modal="true" aria-label="Plant figures">
        <Head>
          <h2>Plant figures</h2>
          <Button $size="sm" $variant="ghost" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Close"><Icon name="close" /></Button>
        </Head>
        <Body>
          <Segmented role="tablist" aria-label="Figure group">
            {tabs.map(([id, label]) => <SegmentButton key={id} role="tab" $active={tab === id} onClick={() => setTab(id)}>{label}</SegmentButton>)}
          </Segmented>

          {tab === 'plant' && (
            <Rows>
              {PLANT_FIELDS.map(([k, label, unit]) => (
                <NumberRow key={k} label={label} unit={unit} value={a.plant[k]} onChange={(v) => update('plant', null, k, v)} />
              ))}
            </Rows>
          )}

          {tab === 'lines' && LINE_IDS.map((id) => (
            <div key={id}>
              <Sub>{LINE_LABEL[id]}</Sub>
              <Rows>
                {LINE_FIELDS.map(([k, label, unit]) => (
                  <NumberRow key={k} label={label} unit={unit} value={a.lines[id][k]} onChange={(v) => update('lines', id, k, v)} />
                ))}
              </Rows>
            </div>
          ))}

          {tab === 'machines' && (
            <>
              <Segmented role="group" aria-label="Machine">
                {MACHINE_TYPES.map((id) => <SegmentButton key={id} $active={machine === id} onClick={() => setMachine(id)}>{a.machines[id].label}</SegmentButton>)}
              </Segmented>
              <Rows>
                {MACHINE_FIELDS.map(([k, label, unit]) => (
                  <NumberRow key={k} label={label} unit={unit} value={a.machines[machine][k]} onChange={(v) => update('machines', machine, k, v)} />
                ))}
              </Rows>
            </>
          )}
        </Body>
        <Foot>
          Saved in this browser as you type.
          {!usingDefaults && <Button $size="sm" $variant="ghost" style={{ marginLeft: 'auto' }} onClick={reset}>Restore defaults</Button>}
          <Button $size="sm" $variant="primary" style={{ marginLeft: usingDefaults ? 'auto' : 0 }} onClick={onClose}>Done</Button>
        </Foot>
      </Dialog>
    </Overlay>,
    document.body,
  );
}

export default function PlantFigures({ show = ['plant', 'lines', 'machines'], ...figures }) {
  const [open, setOpen] = useState(false);
  const { plant } = figures.assumptions;
  return (
    <>
      <Bar>
        <span>
          Based on {figures.usingDefaults ? 'default' : 'your'} plant figures: {plant.shiftsPerDay} × {plant.hoursPerShift} h shifts,
          {' '}{plant.oeePct}% OEE, RM {plant.tariffPerKwh}/kWh.
        </span>
        {figures.usingDefaults && <Tag $tone="warning">Replace with your plant's</Tag>}
        <Button $size="sm" $variant="secondary" style={{ marginLeft: 'auto' }} onClick={() => setOpen(true)}>Edit figures</Button>
      </Bar>
      {open && <Editor {...figures} show={show} onClose={() => setOpen(false)} />}
    </>
  );
}
