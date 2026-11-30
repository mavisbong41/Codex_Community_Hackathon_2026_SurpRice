import { useNavigate } from 'react-router-dom';
import styled from 'styled-components';
import logoSrc from './assets/SurpRice_logo.svg';
import { FactoryDataProvider, useFactoryData } from './context/FactoryData';
import { useSession } from './context/Session';
import RoleTag from './components/ui/RoleTag';
import { Icon } from './components/ui/icons';
import {
  Button, Callout, Dot, LoadingBlock, Panel, PanelBody, PanelHeader, PanelMeta, PanelTitle, SourceTag, StatusTag, Table,
} from './components/ui/kit';
import { LINE_COLORS, STATUS_CONFIG, T } from './styles/theme';
import { LINES, machineStatus } from './services/assetView';
import { formatRul } from './services/rulUnits';

const Root = styled.div`
  min-height: 100vh;
  background: ${T.bg};
  display: grid;
  grid-template-rows: 46px 1fr;
`;

const Top = styled.header`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 16px;
  background: ${T.surface};
  border-bottom: 1px solid ${T.border};
  img { height: 24px; }
  strong { font-size: 14px; }
`;

const Main = styled.main`
  width: 100%;
  max-width: 1180px;
  margin: 0 auto;
  padding: 24px 20px 40px;
  display: grid;
  gap: 16px;
  align-content: start;
`;

const Hero = styled.section`
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  h1 { font-size: 22px; font-weight: 600; }
  p { font-size: 13px; color: ${T.sub}; margin-top: 4px; max-width: 640px; line-height: 1.5; }
`;

const Grid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
  @media (max-width: 900px) { grid-template-columns: 1fr; }
`;

const Routes = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 10px;
`;

const RouteButton = styled.button.attrs({ type: 'button' })`
  display: grid;
  grid-template-columns: 20px 1fr;
  gap: 10px;
  text-align: left;
  padding: 12px 14px;
  background: ${T.surface};
  border: 1px solid ${T.border};
  border-radius: 8px;
  cursor: pointer;
  color: ${T.text};
  font: inherit;
  svg { color: ${T.accent}; margin-top: 1px; }
  strong { display: block; font-size: 13px; font-weight: 600; }
  span { font-size: 12px; color: ${T.sub}; line-height: 1.45; }
  &:hover { border-color: ${T.borderStrong}; background: ${T.surfaceAlt}; }
`;

const AlertRow = styled.button.attrs({ type: 'button' })`
  display: grid;
  grid-template-columns: 10px 1fr;
  gap: 10px;
  width: 100%;
  text-align: left;
  padding: 9px 0;
  border: none;
  border-bottom: 1px solid ${T.border};
  background: none;
  cursor: pointer;
  font: inherit;
  color: ${T.text};
  &:last-child { border-bottom: none; }
  strong { display: block; font-size: 12.5px; font-weight: 600; }
  span { font-size: 12px; color: ${T.sub}; }
  &:hover strong { color: ${T.accent}; }
  i { margin-top: 5px; }
`;

const ROUTES = [
  ['dashboard', 'Monitoring', 'Twin, telemetry channels, RUL and degradation evidence for any asset.', '/overall/dashboard'],
  ['wrench', 'Maintenance', 'Open recommendations, schedule and complete actions, review history.', '/overall/maintenance'],
  ['bearing', 'Real bearing data', 'Measured XJTU-SY vibration replay with provisional warnings.', '/overall/bearing'],
  ['simulate', 'Simulators', 'Parametric what-if tools; outputs follow from assumed inputs.', '/overall/ai-prediction'],
];

function displayName(session) {
  if (session.isGuest) return 'Guest';
  return (session.label.split('@')[0] || 'Operator').replace(/[._-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function Content() {
  const navigate = useNavigate();
  const session = useSession();
  const onLogout = async () => { await session.signOut(); navigate('/login'); };
  const { machines, bearingAssets, alerts, loading, error, updatedAt } = useFactoryData();
  const counts = machines.reduce((acc, m) => { const s = machineStatus(m); acc[s] = (acc[s] || 0) + 1; return acc; }, {});

  return (
    <Root>
      <Top>
        <img src={logoSrc} alt="" />
        <strong>SurpRice</strong>
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, color: T.sub }}>
          <Icon name="user" size={14} />{session.label}<RoleTag session={session} />
          <Button $size="sm" $variant="ghost" onClick={onLogout}><Icon name="logout" size={14} />Sign out</Button>
        </span>
      </Top>
      <Main>
        <Hero>
          <div>
            <h1>Welcome, {displayName(session)}</h1>
            <p>Current factory state from the prediction service. Factory machines run on synthetic demo telemetry; the bearing assets replay real laboratory measurements.</p>
          </div>
          <Button $variant="primary" onClick={() => navigate('/overall/dashboard')}>Open workspace<Icon name="chevronRight" size={14} /></Button>
        </Hero>

        {error && !machines.length && (
          <Callout tone="danger" title="Backend unavailable" role="alert">
            {error}. Machine status cannot be shown until the API is reachable; the workspace will show the same message.
          </Callout>
        )}

        <Grid>
          <Panel>
            <PanelHeader>
              <PanelTitle><Icon name="factory" />Factory status</PanelTitle>
              <PanelMeta>{updatedAt ? `updated ${updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}</PanelMeta>
              <span style={{ marginLeft: 'auto' }}><SourceTag source="synthetic" /></span>
            </PanelHeader>
            <PanelBody>
              {loading && !machines.length ? <LoadingBlock label="Loading machine status…" /> : machines.length > 0 && <>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 10, fontSize: 12.5, color: T.sub }}>
                  {['emergency', 'warning', 'unrated', 'normal'].filter((s) => counts[s]).map((s) => (
                    <span key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Dot $color={STATUS_CONFIG[s].color} /><strong className="num" style={{ color: T.text }}>{counts[s]}</strong>{STATUS_CONFIG[s].label}
                    </span>
                  ))}
                </div>
                <Table>
                  <thead><tr><th>Line</th><th>Machine</th><th>Status</th><th style={{ textAlign: 'right' }}>RUL</th></tr></thead>
                  <tbody>
                    {LINES.flatMap((line) => machines.filter((m) => m.lineId === line.id).map((m, i) => (
                      <tr key={m.id} onClick={() => navigate(`/${m.id}/dashboard`)} style={{ cursor: 'pointer' }}>
                        <td>{i === 0 && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Dot $color={LINE_COLORS[line.id]} />{line.label}</span>}</td>
                        <td>{m.name.replace(/^Line \d+ · /, '')}</td>
                        <td><StatusTag status={machineStatus(m)} /></td>
                        <td className="num" style={{ textAlign: 'right' }}>{formatRul(m.prediction)}</td>
                      </tr>
                    )))}
                  </tbody>
                </Table>
              </>}
            </PanelBody>
          </Panel>

          <div style={{ display: 'grid', gap: 16 }}>
            <Panel>
              <PanelHeader>
                <PanelTitle><Icon name="bell" />Needs attention</PanelTitle>
                <PanelMeta>{alerts.length} open</PanelMeta>
              </PanelHeader>
              <PanelBody>
                {!loading && alerts.length === 0 && !error && <p style={{ fontSize: 12.5, color: T.sub }}>No critical or due-soon recommendations and no degradation alarms.</p>}
                {alerts.slice(0, 6).map((a) => (
                  <AlertRow key={a.id} onClick={() => navigate(a.route === 'bearing' ? '/overall/bearing' : `/${a.assetId}/${a.route}`)}>
                    <Dot as="i" $color={a.severity === 'danger' ? T.danger : T.warning} />
                    <div><strong>{a.title}</strong><span>{a.detail}</span></div>
                  </AlertRow>
                ))}
              </PanelBody>
            </Panel>
            <Panel>
              <PanelHeader>
                <PanelTitle><Icon name="bearing" />Laboratory assets</PanelTitle>
                <span style={{ marginLeft: 'auto' }}><SourceTag source="measured" /></span>
              </PanelHeader>
              <PanelBody style={{ fontSize: 12.5, color: T.sub }}>
                {bearingAssets.length ? `${bearingAssets.length} XJTU-SY bearing replay${bearingAssets.length > 1 ? 's' : ''} loaded. Historical test-rig data, not live plant sensors.`
                  : 'No bearing replay has been ingested yet.'}
              </PanelBody>
            </Panel>
          </div>
        </Grid>

        <section aria-label="Start work" style={{ display: 'grid', gap: 8 }}>
          <h2 style={{ fontSize: 13, fontWeight: 600, color: T.sub }}>Start work</h2>
          <Routes>
            {ROUTES.map(([icon, title, text, path]) => (
              <RouteButton key={title} onClick={() => navigate(path)}>
                <Icon name={icon} /><div><strong>{title}</strong><span>{text}</span></div>
              </RouteButton>
            ))}
          </Routes>
        </section>
      </Main>
    </Root>
  );
}

export default function WelcomePage() {
  return <FactoryDataProvider><Content /></FactoryDataProvider>;
}
