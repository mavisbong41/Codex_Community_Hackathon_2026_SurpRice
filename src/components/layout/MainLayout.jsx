import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled, { css } from 'styled-components';
import { NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';

import { LINE_COLORS, STATUS_CONFIG, T } from '../../styles/theme';
import logoSrc from '../../assets/SurpRice_logo.svg';

import Dashboard from '../../pages/Dashboard';
import AIModuleSwitcher from '../../pages/AIModuleSwitcher';
import Maintenance from '../../pages/Maintenance';
import AIAdvisor from '../../pages/AIAdvisor';
import BearingMonitor from '../../pages/BearingMonitor';
import AnomalyModal from '../stage/AnomalyModal';
import SmartSearchBar from '../stage/SmartSearchBar';
import TwinPanel from '../workspace/TwinPanel';
import AssetInspector from '../workspace/AssetInspector';
import { Icon } from '../ui/icons';
import RoleTag from '../ui/RoleTag';
import { useSession } from '../../context/Session';
import { Dot, IconButton, SegmentButton, Segmented, Tag } from '../ui/kit';
import useAnomalyMode from '../../hooks/useAnomalyMode';
import { AnomalyContext } from '../../context/AnomalyContext';
import { FactoryDataProvider, useFactoryData } from '../../context/FactoryData';
import { LINES, assetLabel, breadcrumb, lineStatus, machineStatus, parseAsset } from '../../services/assetView';
import {
  MODES, allowedModes, closePane, expand, fitPanes, loadSaved, persist, resize, resolveLayout, restore, setMode, visiblePanes,
} from '../../services/workspaceLayout';

const NAV = [
  { tab: 'dashboard', label: 'Monitoring', icon: 'dashboard', title: 'Asset health & telemetry' },
  { tab: 'ai-prediction', label: 'Simulators', icon: 'simulate', title: 'What-if simulators' },
  { tab: 'maintenance', label: 'Maintenance', icon: 'wrench', title: 'Plans, schedule & history' },
  { tab: 'ai-advisor', label: 'Advisor', icon: 'advisor', title: 'Operational advisor' },
];
const PAGE_TITLES = {
  dashboard: 'Monitoring', 'ai-prediction': 'Simulators', maintenance: 'Maintenance',
  'ai-advisor': 'Advisor', bearing: 'Real bearing data',
};
const MODE_ICONS = { twin: 'single', split: 'dual', monitor: 'triple', focus: 'focus' };

const Frame = styled.div`
  height: 100vh;
  display: grid;
  grid-template-rows: 46px 1fr;
  grid-template-columns: ${(p) => (p.$collapsed ? '52px' : '228px')} 1fr;
  background: ${T.bg};
`;

const TopBar = styled.header`
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 12px 0 10px;
  background: ${T.surface};
  border-bottom: 1px solid ${T.border};
  z-index: 30;
`;

const Brand = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  width: 206px;
  flex-shrink: 0;
  img { height: 22px; }
  strong { font-size: 14.5px; font-weight: 700; letter-spacing: .01em; color: ${T.text}; }
  span { font-size: 11px; color: ${T.muted}; border-left: 1px solid ${T.border}; padding-left: 8px; }
`;

const SearchSlot = styled.div`
  flex: 1;
  max-width: 460px;
  min-width: 160px;
`;

const TopRight = styled.div`
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  position: relative;
`;

const BackendState = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: ${T.sub};
  padding: 0 8px;
`;

const UserChip = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: ${T.sub};
  padding: 0 4px 0 8px;
  border-left: 1px solid ${T.border};
`;

const AlertCount = styled.span`
  position: absolute;
  top: 1px;
  right: 1px;
  min-width: 15px;
  height: 15px;
  padding: 0 4px;
  border-radius: 8px;
  background: ${(p) => (p.$danger ? T.danger : T.warning)};
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 15px;
  text-align: center;
`;

const Popover = styled.div`
  position: absolute;
  top: 38px;
  right: 0;
  width: 380px;
  max-height: 440px;
  overflow: auto;
  background: ${T.surface};
  border: 1px solid ${T.borderStrong};
  border-radius: 8px;
  box-shadow: 0 12px 32px rgba(19,32,51,.16);
  z-index: 50;
`;

const AlertItem = styled.button.attrs({ type: 'button' })`
  display: grid;
  grid-template-columns: 4px 1fr;
  gap: 10px;
  width: 100%;
  text-align: left;
  padding: 10px 12px;
  border: none;
  border-bottom: 1px solid ${T.border};
  background: ${T.surface};
  cursor: pointer;
  &:hover { background: ${T.surfaceAlt}; }
  i { border-radius: 2px; background: ${(p) => (p.$danger ? T.danger : T.warning)}; }
  strong { display: block; font-size: 12.5px; font-weight: 600; color: ${T.text}; }
  span { font-size: 12px; color: ${T.sub}; }
`;

const Side = styled.nav`
  background: ${T.surface};
  border-right: 1px solid ${T.border};
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
`;

const SideScroll = styled.div`
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 8px 8px 12px;
`;

const SideHeading = styled.div`
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: ${T.muted};
  padding: 12px 8px 6px;
  white-space: nowrap;
`;

const navItemCss = css`
  display: flex;
  align-items: center;
  gap: 10px;
  height: 32px;
  padding: 0 9px;
  border-radius: 6px;
  color: ${T.sub};
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  border: none;
  background: transparent;
  width: 100%;
  cursor: pointer;
  svg { flex-shrink: 0; }
  &:hover { background: ${T.surfaceAlt}; color: ${T.text}; }
`;

const NavItem = styled(NavLink)`
  ${navItemCss}
  &.active { background: ${T.accentL}; color: ${T.accentInk}; font-weight: 600; }
`;

const TreeButton = styled.button.attrs((p) => ({ type: 'button', 'aria-current': p.$active ? 'true' : undefined }))`
  ${navItemCss}
  height: 28px;
  font-size: 12.5px;
  padding-left: ${(p) => 9 + (p.$depth || 0) * 14}px;
  ${(p) => p.$active && css`background: ${T.accentL}; color: ${T.accentInk}; font-weight: 600;`}
  .grow { flex: 1; overflow: hidden; text-overflow: ellipsis; text-align: left; }
`;

const Twisty = styled.span`
  display: inline-flex;
  width: 14px;
  color: ${T.muted};
  margin-right: -4px;
`;

const SideFooter = styled.div`
  border-top: 1px solid ${T.border};
  padding: 6px 8px;
`;

const Main = styled.main`
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
`;

const WorkspaceBar = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  height: 42px;
  padding: 0 12px 0 16px;
  flex-shrink: 0;
`;

const Crumbs = styled.ol`
  display: flex;
  align-items: center;
  gap: 6px;
  list-style: none;
  font-size: 12.5px;
  min-width: 0;
  li { display: flex; align-items: center; gap: 6px; color: ${T.muted}; white-space: nowrap; }
  button { border: none; background: none; color: ${T.sub}; cursor: pointer; font-size: inherit; padding: 2px 3px; border-radius: 4px; }
  button:hover { color: ${T.accent}; background: ${T.accentL}; }
  li:last-child button { color: ${T.text}; font-weight: 600; }
`;

const PageTitle = styled.h1`
  font-size: 15px;
  font-weight: 600;
  color: ${T.text};
  padding-right: 12px;
  border-right: 1px solid ${T.border};
  white-space: nowrap;
`;

const Workspace = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  padding: 0 12px 12px;
`;

const Pane = styled.div`
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  ${(p) => (p.$basis ? css`flex: 0 0 ${p.$basis};` : css`flex: 1 1 0;`)}
`;

const ContentScroll = styled.div`
  flex: 1;
  min-height: 0;
  overflow: auto;
`;

const Divider = styled.div`
  flex: 0 0 10px;
  cursor: col-resize;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
  &::after {
    content: '';
    width: 3px;
    height: 36px;
    border-radius: 2px;
    background: ${(p) => (p.$active ? T.accent : T.borderStrong)};
    transition: background .15s, height .15s;
  }
  &:hover::after, &:focus-visible::after { background: ${T.accentM}; height: 56px; }
  &:focus-visible { outline: none; }
`;

const DrillChip = styled.button.attrs({ type: 'button' })`
  border: 1px dashed ${T.warning};
  background: ${T.warningL};
  color: ${T.warning};
  font-size: 11.5px;
  font-weight: 600;
  height: 26px;
  padding: 0 8px;
  border-radius: 5px;
  cursor: pointer;
`;

const HiddenDrillTrigger = styled.button.attrs({ type: 'button' })`
  position: fixed;
  bottom: 6px;
  right: 6px;
  width: 22px;
  height: 22px;
  opacity: 0.08;
  background: transparent;
  border: none;
  z-index: 60;
`;

function useDivider(containerRef, onFraction, fromRight = false) {
  const [active, setActive] = useState(false);
  const start = useCallback((event) => {
    event.preventDefault();
    setActive(true);
    const rect = containerRef.current.getBoundingClientRect();
    const move = (e) => {
      const x = e.clientX - rect.left;
      onFraction(fromRight ? (rect.width - x) / rect.width : x / rect.width);
    };
    const up = () => {
      setActive(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = 'col-resize';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, [containerRef, onFraction, fromRight]);
  return [active, start];
}

function Shell() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const { mId = 'overall' } = useParams();
  const route = location.pathname.split('/')[2] || 'dashboard';
  const { machines, overview, alerts, error, loading, updatedAt, bearingAssets, refresh } = useFactoryData();
  const parsed = parseAsset(mId);
  const factoryRoute = route !== 'bearing';

  const [narrowViewport, setNarrowViewport] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1000px)').matches);
  const [narrowOpen, setNarrowOpen] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 1000px)');
    if (!mq) return undefined;
    const onChange = (e) => { setNarrowViewport(e.matches); setNarrowOpen(false); };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [savedCollapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('surprice.sidebar') === 'collapsed'; } catch { return false; }
  });
  const [expandedLines, setExpandedLines] = useState(() => new Set([parsed.lineId].filter(Boolean)));
  const [saved, setSaved] = useState(() => loadSaved(typeof localStorage === 'undefined' ? null : localStorage));
  const layout = useMemo(() => resolveLayout(route, saved), [route, saved]);
  const containerRef = useRef(null);
  const [wsWidth, setWsWidth] = useState(0);
  const panes = fitPanes(visiblePanes(layout.mode), wsWidth);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => setWsWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const alertsRef = useRef(null);

  useEffect(() => {
    if (!alertsOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setAlertsOpen(false); };
    const onDown = (e) => { if (alertsRef.current && !alertsRef.current.contains(e.target)) setAlertsOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [alertsOpen]);
  const [newMachineType, setNewMachineType] = useState(null);

  const { anomalyTriggered, triggerAnomaly, getMachineData } = useAnomalyMode();
  const [showDrill, setShowDrill] = useState(false);
  const [modalFilter, setModalFilter] = useState('overall');
  const [historicalAlerts, setHistoricalAlerts] = useState([]);

  const update = useCallback((next) => {
    setSaved((prev) => persist(typeof localStorage === 'undefined' ? null : localStorage, prev, route, next));
  }, [route]);

  useEffect(() => {
    try { localStorage.setItem('surprice.sidebar', savedCollapsed ? 'collapsed' : 'open'); } catch { /* storage unavailable */ }
  }, [savedCollapsed]);
  // On narrow viewports the sidebar starts collapsed without overwriting the saved preference.
  const collapsed = narrowViewport ? !narrowOpen : savedCollapsed;
  const toggleSidebar = () => (narrowViewport ? setNarrowOpen((v) => !v) : setCollapsed((v) => !v));

  const [twinDragging, startTwinDrag] = useDivider(containerRef, useCallback((f) => update(resize(layout, 'twin', f)), [layout, update]));
  const [inspDragging, startInspDrag] = useDivider(containerRef, useCallback((f) => update(resize(layout, 'inspector', f)), [layout, update]), true);

  const keyResize = (pane, sign) => (e) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === 'ArrowLeft') { e.preventDefault(); update(resize(layout, pane, layout[pane] - sign * step)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); update(resize(layout, pane, layout[pane] + sign * step)); }
  };

  const selectAsset = (id) => navigate(`/${id}/${route === 'bearing' ? 'dashboard' : route}`);
  const toggleLine = (lineId) => setExpandedLines((prev) => {
    const next = new Set(prev);
    if (next.has(lineId)) next.delete(lineId); else next.add(lineId);
    return next;
  });

  const anomalyValue = useMemo(() => ({ getMachineData }), [getMachineData]);
  const dangerCount = alerts.filter((a) => a.severity === 'danger').length;
  const showContent = panes.content;
  const twinBasis = panes.content ? `${Math.round(layout.twin * 1000) / 10}%` : null;
  const inspectorBasis = `${Math.round(layout.inspector * 1000) / 10}%`;

  const contentPage = (
    <Routes>
      <Route path="dashboard" element={<Dashboard mId={mId} />} />
      <Route path="ai-prediction" element={<AIModuleSwitcher mId={mId} onNewMachineSelect={setNewMachineType} />} />
      <Route path="maintenance" element={<Maintenance mId={mId} />} />
      <Route path="ai-advisor" element={<AIAdvisor mId={mId} />} />
      <Route path="bearing" element={<BearingMonitor />} />
    </Routes>
  );

  return (
    <AnomalyContext.Provider value={anomalyValue}>
      <Frame $collapsed={collapsed}>
        <TopBar>
          <Brand>
            <img src={logoSrc} alt="" />
            <strong>SurpRice</strong>
            <span>Predictive maintenance</span>
          </Brand>
          <SearchSlot><SmartSearchBar mId={mId} currentTab={route === 'bearing' ? 'dashboard' : route} navigate={navigate} /></SearchSlot>
          <TopRight>
            {anomalyTriggered && <DrillChip onClick={() => setShowDrill(true)} title="A simulated anomaly drill is running">Simulated drill active</DrillChip>}
            <BackendState title={updatedAt ? `Last refreshed ${updatedAt.toLocaleTimeString()}` : ''}>
              <Dot $color={error ? T.danger : loading ? T.offline : T.success} />
              {error ? 'Backend offline' : loading ? 'Connecting…' : `API connected · ${updatedAt?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
            </BackendState>
            <div style={{ position: 'relative' }} ref={alertsRef}>
              <IconButton aria-label={`Alerts (${alerts.length})`} title="Alerts from backend evidence" $active={alertsOpen}
                aria-expanded={alertsOpen} onClick={() => setAlertsOpen((v) => !v)}><Icon name="bell" /></IconButton>
              {alerts.length > 0 && <AlertCount $danger={dangerCount > 0}>{alerts.length}</AlertCount>}
              {alertsOpen && <Popover role="dialog" aria-label="Alerts">
                <div style={{ padding: '10px 12px', borderBottom: `1px solid ${T.border}`, fontSize: 12, color: T.sub }}>
                  <strong style={{ color: T.text, fontSize: 13 }}>Alerts</strong> · from model recommendations, degradation evidence and bearing warnings
                </div>
                {alerts.length === 0 && <div style={{ padding: 16, fontSize: 12.5, color: T.sub }}>No active alerts.</div>}
                {alerts.map((a) => (
                  <AlertItem key={a.id} $danger={a.severity === 'danger'} onClick={() => {
                    setAlertsOpen(false);
                    navigate(a.route === 'bearing' ? `/${mId}/bearing` : `/${a.assetId}/${a.route}`);
                  }}>
                    <i /><div><strong>{a.title}</strong><span>{a.detail}</span></div>
                  </AlertItem>
                ))}
              </Popover>}
            </div>
            <UserChip><Icon name="user" />{session.label}<RoleTag session={session} /></UserChip>
            <IconButton aria-label="Sign out" title="Sign out" onClick={async () => { await session.signOut(); navigate('/login'); }}><Icon name="logout" /></IconButton>
          </TopRight>
        </TopBar>

        <Side aria-label="Primary navigation">
          <SideScroll>
            {!collapsed && <SideHeading>Workspace</SideHeading>}
            {NAV.map((item) => (
              <NavItem key={item.tab} to={`/${mId}/${item.tab}`} title={collapsed ? item.label : item.title}>
                <Icon name={item.icon} />{!collapsed && item.label}
              </NavItem>
            ))}
            {!collapsed && <SideHeading>Factory assets · demo</SideHeading>}
            {collapsed && <div style={{ height: 1, background: T.border, margin: '10px 4px' }} />}
            <TreeButton $active={factoryRoute && parsed.kind === 'overall'} onClick={() => selectAsset('overall')} title="Factory overview">
              <Icon name="factory" />{!collapsed && <span className="grow">Rice mill (all lines)</span>}
            </TreeButton>
            {!collapsed && LINES.map((line) => {
              const open = expandedLines.has(line.id) || (parsed.kind === 'machine' && parsed.lineId === line.id);
              const members = machines.filter((m) => m.lineId === line.id);
              return (
                <div key={line.id}>
                  <TreeButton $depth={0} $active={factoryRoute && mId === line.id} aria-expanded={open}
                    aria-label={`${line.label}, ${STATUS_CONFIG[lineStatus(machines, line.id)]?.label || 'no status'}`}
                    onClick={() => { selectAsset(line.id); if (!open) toggleLine(line.id); }}>
                    <Twisty role="presentation" onClick={(e) => { e.stopPropagation(); toggleLine(line.id); }}>
                      <Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} />
                    </Twisty>
                    <span style={{ width: 3, height: 14, borderRadius: 2, background: LINE_COLORS[line.id] }} />
                    <span className="grow">{line.label}</span>
                    <Dot $color={STATUS_CONFIG[lineStatus(machines, line.id)]?.color} title={STATUS_CONFIG[lineStatus(machines, line.id)]?.label} />
                  </TreeButton>
                  {open && members.map((m) => (
                    <TreeButton key={m.id} $depth={2} $active={factoryRoute && mId === m.id} onClick={() => selectAsset(m.id)}
                      aria-label={`${m.name.replace(/^Line \d+ · /, '')}, ${STATUS_CONFIG[machineStatus(m)]?.label}`}>
                      <span className="grow">{m.name.replace(/^Line \d+ · /, '')}</span>
                      <Dot $color={STATUS_CONFIG[machineStatus(m)]?.color} title={STATUS_CONFIG[machineStatus(m)]?.label} />
                    </TreeButton>
                  ))}
                </div>
              );
            })}
            {!collapsed && <SideHeading>Laboratory assets · measured</SideHeading>}
            <NavItem to={`/${mId}/bearing`} title="Real measured bearing data (historical replay)">
              <Icon name="bearing" />{!collapsed && <span style={{ flex: 1 }}>Real bearing data</span>}
              {!collapsed && bearingAssets.length > 0 && <span className="num" style={{ fontSize: 11, color: T.muted }}>{bearingAssets.length}</span>}
            </NavItem>
          </SideScroll>
          <SideFooter>
            <TreeButton onClick={toggleSidebar} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
              <Icon name="sidebar" />{!collapsed && <span className="grow">Collapse sidebar</span>}
            </TreeButton>
          </SideFooter>
        </Side>

        <Main>
          <WorkspaceBar>
            <PageTitle>{PAGE_TITLES[route] || 'SurpRice'}</PageTitle>
            {route !== 'bearing' && <Crumbs aria-label="Selected asset">
              {breadcrumb(mId, machines).map((crumb, i) => (
                <li key={crumb.id}>{i > 0 && <Icon name="chevronRight" size={11} />}
                  <button type="button" onClick={() => selectAsset(crumb.id)} aria-current={crumb.id === mId ? 'page' : undefined}>{crumb.label}</button>
                </li>
              ))}
            </Crumbs>}
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
              {panes.fitted && <Tag title="The workspace is too narrow for three panels; widen the window or collapse the sidebar">Inspector hidden (narrow)</Tag>}
              {allowedModes(route).length > 1 && <Segmented role="group" aria-label="Workspace layout">
                {allowedModes(route).map((mode) => (
                  <SegmentButton key={mode} $active={layout.mode === mode} title={MODES[mode].label} aria-label={MODES[mode].label}
                    aria-pressed={layout.mode === mode} onClick={() => update(setMode(layout, route, mode))}>
                    <Icon name={MODE_ICONS[mode]} />
                  </SegmentButton>
                ))}
              </Segmented>}
              {showContent && allowedModes(route).length > 1 && (layout.mode === 'focus'
                ? <IconButton title="Restore panels" aria-label="Restore panels" onClick={() => update(restore(layout, route))}><Icon name="collapse" /></IconButton>
                : <IconButton title="Expand page" aria-label="Expand page" onClick={() => update(expand(layout, route))}><Icon name="expand" /></IconButton>)}
            </div>
          </WorkspaceBar>

          <Workspace ref={containerRef}>
            {panes.twin && (
              <Pane $basis={twinBasis}>
                <TwinPanel mId={mId} machines={machines} currentTab={route} navigate={navigate} showNewMachine={newMachineType}
                  maximized={layout.mode === 'twin'}
                  onMaximize={() => update(layout.mode === 'twin' ? restore(layout, route) : { ...setMode(layout, route, 'twin'), previous: layout.mode })}
                  onClose={panes.content ? () => update(closePane(layout, route, 'twin')) : null} />
              </Pane>
            )}
            {panes.twin && showContent && (
              <Divider role="separator" aria-orientation="vertical" aria-label="Resize digital twin" tabIndex={0}
                aria-valuemin={22} aria-valuemax={72} aria-valuenow={Math.round(layout.twin * 100)} $active={twinDragging}
                onPointerDown={startTwinDrag} onKeyDown={keyResize('twin', 1)}
                onDoubleClick={() => update(resize(layout, 'twin', 0.4))} />
            )}
            {showContent && (
              <Pane>
                <ContentScroll>{contentPage}</ContentScroll>
              </Pane>
            )}
            {panes.inspector && (
              <>
                <Divider role="separator" aria-orientation="vertical" aria-label="Resize inspector" tabIndex={0}
                  aria-valuemin={16} aria-valuemax={40} aria-valuenow={Math.round(layout.inspector * 100)} $active={inspDragging}
                  onPointerDown={startInspDrag} onKeyDown={keyResize('inspector', -1)}
                  onDoubleClick={() => update(resize(layout, 'inspector', 0.24))} />
                <Pane $basis={inspectorBasis}>
                  <AssetInspector mId={mId} machines={machines} actions={overview?.actions} loading={loading} error={error}
                    navigate={navigate} onRefresh={refresh} onClose={() => update(closePane(layout, route, 'inspector'))} />
                </Pane>
              </>
            )}
          </Workspace>
        </Main>
      </Frame>

      <AnomalyModal isOpen={showDrill} onClose={() => setShowDrill(false)} filter={modalFilter} onFilterChange={setModalFilter}
        onViewDetails={(id) => navigate(`/${id}/dashboard`)} historicalAlerts={historicalAlerts}
        onResolveAlert={(machineId, action) => setHistoricalAlerts((prev) => [{
          id: Date.now(), machine: assetLabel(machineId, machines),
          issue: action === 'maintenance' ? 'Maintenance contacted (drill)' : 'Emergency stop (drill)', time: 'just now',
        }, ...prev])} />
      <HiddenDrillTrigger onClick={() => { triggerAnomaly(); setShowDrill(true); }} title="Start simulated anomaly drill" aria-label="Start simulated anomaly drill" />
    </AnomalyContext.Provider>
  );
}

export default function MainLayout() {
  return (
    <FactoryDataProvider>
      <Shell />
    </FactoryDataProvider>
  );
}
