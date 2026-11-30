import { useEffect, useState } from 'react';
import styled from 'styled-components';
import FactoryScene from '../digitalTwin/FactoryScene';
import QuickDeployBar from '../stage/QuickDeployBar';
import AssetBriefing from './AssetBriefing';
import { Icon } from '../ui/icons';
import { IconButton, PanelActions, PanelHeader, PanelTitle, SegmentButton, Segmented, SourceTag, StatusTag } from '../ui/kit';
import { LINE_COLORS, T } from '../../styles/theme';
import { LINES, assetLabel, lineStatus, machineStatus, parseAsset } from '../../services/assetView';
import { fetchDashboard } from '../../services/backendApi';

const Wrap = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 8px;
  overflow: hidden;
  container-type: inline-size;
  @container (max-width: 600px) { .twin-title-text { display: none; } }
  @container (max-width: 680px) { .twin-hint { display: none; } }
  @container (max-width: 460px) { header { flex-wrap: wrap; row-gap: 6px; } }
`;

const Viewport = styled.div`
  position: relative;
  flex: 1;
  min-height: 0;
  background: #EEF3F8;
`;

const Overlay = styled.div`
  position: absolute;
  left: 10px;
  bottom: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: rgba(255, 255, 255, 0.94);
  border: 1px solid ${T.border};
  border-radius: 6px;
  font-size: 12px;
  color: ${T.sub};
  pointer-events: none;
  max-width: calc(100% - 20px);
  white-space: nowrap;
  overflow: hidden;
  > span:nth-child(2) { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
`;

const Swatch = styled.span`
  width: 10px;
  height: 3px;
  border-radius: 2px;
  background: ${(p) => p.$c};
`;

const Hint = styled.div`
  position: absolute;
  right: 10px;
  bottom: 10px;
  font-size: 11px;
  color: ${T.muted};
  background: rgba(255, 255, 255, 0.85);
  border-radius: 4px;
  padding: 3px 7px;
  pointer-events: none;
`;

export default function TwinPanel({ mId, machines, currentTab, navigate, onMaximize, onClose, maximized, showNewMachine }) {
  const parsed = parseAsset(mId);
  const [sceneKey, setSceneKey] = useState(0);
  const [planner, setPlanner] = useState(false);
  const [assistant, setAssistant] = useState(false);
  const [briefing, setBriefing] = useState({ data: null, error: '' });
  const tab = currentTab === 'bearing' ? 'dashboard' : currentTab;
  const go = (id) => navigate(`/${id}/${tab}`);
  const selectedMachine = machines.find((m) => m.id === mId);
  const status = selectedMachine ? machineStatus(selectedMachine) : parsed.lineId ? lineStatus(machines, parsed.lineId) : null;

  useEffect(() => {
    if (!assistant) return undefined;
    const controller = new AbortController();
    fetchDashboard(mId, { signal: controller.signal })
      .then((data) => setBriefing({ data, error: '' }))
      .catch((err) => { if (err.name !== 'AbortError') setBriefing({ data: null, error: err.message }); });
    return () => controller.abort();
  }, [assistant, mId]);

  return (
    <Wrap aria-label="Digital twin">
      <PanelHeader>
        <PanelTitle title="Digital twin"><Icon name="twin" /><span className="twin-title-text">Digital twin</span></PanelTitle>
        <Segmented role="group" aria-label="Production line">
          <SegmentButton $active={parsed.kind === 'overall'} onClick={() => go('overall')}>Factory</SegmentButton>
          {LINES.map((line) => (
            <SegmentButton key={line.id} $active={parsed.lineId === line.id} onClick={() => go(line.id)} title={line.label} aria-label={line.label}>
              <Swatch $c={LINE_COLORS[line.id]} />{line.label.replace('Line ', 'L')}
            </SegmentButton>
          ))}
        </Segmented>
        <PanelActions>
          <IconButton title="Focus selected asset" aria-label="Focus selected asset" disabled={parsed.kind === 'overall'}
            onClick={() => setSceneKey((k) => k + 1)}><Icon name="target" /></IconButton>
          <IconButton title="Reset view to factory" aria-label="Reset view to factory" onClick={() => { go('overall'); setSceneKey((k) => k + 1); }}>
            <Icon name="reset" /></IconButton>
          <IconButton title="Layout planner (simulation)" aria-label="Layout planner (simulation)" $active={planner}
            onClick={() => setPlanner((v) => !v)} disabled={parsed.kind !== 'overall'}><Icon name="layers" /></IconButton>
          <IconButton title="Briefing (rule-based, from backend data)" aria-label="Asset briefing" $active={assistant}
            onClick={() => setAssistant((v) => !v)}><Icon name="chat" /></IconButton>
          <IconButton title={maximized ? 'Restore panels' : 'Maximise twin'} aria-label={maximized ? 'Restore panels' : 'Maximise twin'}
            onClick={onMaximize}><Icon name={maximized ? 'collapse' : 'expand'} /></IconButton>
          {onClose && <IconButton title="Hide twin" aria-label="Hide twin" onClick={onClose}><Icon name="close" /></IconButton>}
        </PanelActions>
      </PanelHeader>
      <Viewport>
        <FactoryScene key={sceneKey} mId={mId} showNewMachine={showNewMachine} onSelectMachine={(id) => go(id)}
          statuses={Object.fromEntries(machines.map((m) => [m.id, machineStatus(m)]))} />
        {planner && parsed.kind === 'overall' && <QuickDeployBar visible />}
        <Overlay>
          <SourceTag source="synthetic" title="Factory telemetry is generated demo data" />
          <span style={{ color: T.text, fontWeight: 600 }}>{assetLabel(mId, machines)}</span>
          {status && <StatusTag status={status} />}
        </Overlay>
        <Hint className="twin-hint">Drag to orbit · wheel to zoom · click a machine to inspect</Hint>
      </Viewport>
      {assistant && <AssetBriefing data={briefing.data} error={briefing.error} machine={selectedMachine}
        onOpenPlan={() => navigate(`/${mId}/maintenance`)} onClose={() => setAssistant(false)} />}
    </Wrap>
  );
}
