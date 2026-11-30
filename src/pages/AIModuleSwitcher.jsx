import { useState } from 'react';
import AIPrediction from './AIPrediction';
import AIProductionPlanner from './AIProductionPlanner';
import { SegmentButton, Segmented } from '../components/ui/kit';

export default function AIModuleSwitcher({ mId, onNewMachineSelect }) {
  const [mode, setMode] = useState('machine');

  return (
    <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Segmented role="tablist" aria-label="Simulator">
          <SegmentButton role="tab" aria-selected={mode === 'machine'} $active={mode === 'machine'} onClick={() => setMode('machine')}>
            Machine investment
          </SegmentButton>
          <SegmentButton role="tab" aria-selected={mode === 'production'} $active={mode === 'production'} onClick={() => setMode('production')}>
            Production planner
          </SegmentButton>
        </Segmented>
        <span style={{ fontSize: 12, color: '#45536A' }}>Parametric what-if simulators: outputs follow from assumed inputs, not from plant measurements.</span>
      </div>
      {mode === 'machine'
        ? <AIPrediction mId={mId} onNewMachineSelect={onNewMachineSelect} />
        : <AIProductionPlanner />}
    </div>
  );
}
