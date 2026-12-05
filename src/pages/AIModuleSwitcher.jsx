import { useState } from 'react';
import MachineInvestment from './MachineInvestment';
import ProductionPlanner from './ProductionPlanner';
import PlantFigures from '../components/simulators/PlantFigures';
import { usePlantAssumptions } from '../components/simulators/usePlantAssumptions';
import { SegmentButton, Segmented } from '../components/ui/kit';
import { T } from '../styles/theme';

export default function AIModuleSwitcher({ mId, onNewMachineSelect, placement }) {
  const [mode, setMode] = useState('machine');
  const figures = usePlantAssumptions();

  return (
    <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Segmented role="tablist" aria-label="Planning tool">
          <SegmentButton role="tab" $active={mode === 'machine'} onClick={() => setMode('machine')}>Machine investment</SegmentButton>
          <SegmentButton role="tab" $active={mode === 'production'} onClick={() => { setMode('production'); onNewMachineSelect?.(null); }}>
            Production planner
          </SegmentButton>
        </Segmented>
        <span style={{ fontSize: 12, color: T.sub }}>Planning calculations from your plant figures. Not plant measurements.</span>
      </div>
      {mode === 'machine'
        ? <MachineInvestment mId={mId} assumptions={figures.assumptions} onNewMachineSelect={onNewMachineSelect} placement={placement} />
        : <ProductionPlanner assumptions={figures.assumptions} />}
      <PlantFigures {...figures} show={mode === 'machine' ? ['plant', 'lines', 'machines'] : ['plant', 'lines']} />
    </div>
  );
}
