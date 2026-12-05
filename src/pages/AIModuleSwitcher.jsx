import { useState } from 'react';
import MachineInvestment from './MachineInvestment';
import ProductionPlanner from './ProductionPlanner';
import PlantFigures from '../components/simulators/PlantFigures';
import { usePlantAssumptions } from '../components/simulators/usePlantAssumptions';
import { SegmentButton, Segmented } from '../components/ui/kit';

export default function AIModuleSwitcher({ mId, onNewMachineSelect, placement }) {
  const [mode, setMode] = useState('machine');
  const figures = usePlantAssumptions();

  return (
    <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
      <Segmented role="tablist" aria-label="Planning tool" style={{ justifySelf: 'start' }}>
        <SegmentButton role="tab" $active={mode === 'machine'} onClick={() => setMode('machine')}>Add a machine</SegmentButton>
        <SegmentButton role="tab" $active={mode === 'production'} onClick={() => { setMode('production'); onNewMachineSelect?.(null); }}>
          Plan production
        </SegmentButton>
      </Segmented>
      <PlantFigures {...figures} show={mode === 'machine' ? ['plant', 'lines', 'machines'] : ['plant', 'lines']} />
      {mode === 'machine'
        ? <MachineInvestment mId={mId} assumptions={figures.assumptions} onNewMachineSelect={onNewMachineSelect} placement={placement} />
        : <ProductionPlanner assumptions={figures.assumptions} />}
    </div>
  );
}
