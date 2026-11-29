import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import styled, { keyframes } from 'styled-components';
import LightweightFactoryTwin from './components/stage/LightweightFactoryTwin';
import { fetchDashboard } from './services/backendApi';
import { formatRul, formatRulMetric, rulBasisLabel } from './services/rulUnits';

const fadeUp = keyframes`
  from { opacity: 0; transform: translateY(12px); }
  to { opacity: 1; transform: translateY(0); }
`;

const pulse = keyframes`
  0%, 100% { opacity: 1; box-shadow: 0 0 0 0 rgba(5,150,105,.24); }
  50% { opacity: .65; box-shadow: 0 0 0 7px rgba(5,150,105,0); }
`;

const boot = keyframes`
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
`;

const Root = styled.div`
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  display: grid;
  grid-template-rows: 56px 1fr;
  background:
    linear-gradient(90deg, rgba(15,23,42,.04) 1px, transparent 1px),
    linear-gradient(0deg, rgba(15,23,42,.035) 1px, transparent 1px),
    #f5f7fb;
  background-size: 34px 34px;
  color: #0f172a;
  font-family: 'Plus Jakarta Sans', 'DM Sans', sans-serif;
`;

const TopBar = styled.header`
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 0 22px;
  background: rgba(255,255,255,.92);
  border-bottom: 1px solid #dbe3ef;
  box-shadow: 0 1px 10px rgba(15,23,42,.05);
  z-index: 5;
`;

const Brand = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 214px;
`;

const BrandMark = styled.div`
  width: 32px;
  height: 32px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1748c8;
  font-weight: 900;
`;

const BrandText = styled.div`
  font-size: .95rem;
  font-weight: 850;
  letter-spacing: -.03em;
`;

const TopDivider = styled.div`
  width: 1px;
  height: 24px;
  background: #dbe3ef;
`;

const StatusRail = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
`;

const StatusPill = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 1px solid ${(p) => p.$warn ? '#fde68a' : '#dbe3ef'};
  background: ${(p) => p.$warn ? '#fffbeb' : '#fff'};
  border-radius: 999px;
  padding: 6px 10px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .55rem;
  font-weight: 800;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: ${(p) => p.$warn ? '#b45309' : '#475569'};
  white-space: nowrap;
`;

const LiveDot = styled.span`
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: ${(p) => p.$warn ? '#d97706' : '#059669'};
  animation: ${pulse} 2.2s ease infinite;
`;

const UserBlock = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

const Avatar = styled.div`
  width: 32px;
  height: 32px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  border: 1px solid #dbe3ef;
  background: #f8fafc;
  font-weight: 900;
  color: #1748c8;
`;

const UserName = styled.div`
  font-size: .7rem;
  font-weight: 800;
`;

const UserRole = styled.div`
  margin-top: 2px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .46rem;
  letter-spacing: .12em;
  text-transform: uppercase;
  color: #64748b;
`;

const Main = styled.main`
  min-height: 0;
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr) 360px;
  gap: 14px;
  padding: 14px;

  @media (max-width: 1180px) {
    grid-template-columns: 290px minmax(0, 1fr);
  }
`;

const Column = styled.section`
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

const Card = styled.div`
  background: rgba(255,255,255,.94);
  border: 1px solid #dbe3ef;
  border-radius: 10px;
  box-shadow: 0 10px 28px rgba(15,23,42,.06);
  overflow: hidden;
  animation: ${fadeUp} .46s ${(p) => p.$delay || 0}s ease both;
`;

const CardHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-bottom: 1px solid #eef2f7;
  background: #fbfdff;
`;

const CardTitle = styled.div`
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .56rem;
  font-weight: 900;
  letter-spacing: .16em;
  text-transform: uppercase;
  color: #1748c8;
`;

const CardMeta = styled.div`
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .5rem;
  color: #64748b;
  white-space: nowrap;
`;

const OverviewCard = styled(Card)`
  padding: 18px;
`;

const Greeting = styled.div`
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .56rem;
  font-weight: 900;
  letter-spacing: .14em;
  text-transform: uppercase;
  color: #059669;
`;

const BigName = styled.div`
  margin-top: 10px;
  font-size: 1.55rem;
  font-weight: 850;
  letter-spacing: -.045em;
`;

const OverviewCopy = styled.div`
  margin-top: 10px;
  font-size: .78rem;
  line-height: 1.65;
  color: #475569;
`;

const PrimaryButton = styled.button`
  width: 100%;
  margin-top: 16px;
  border: 0;
  border-radius: 8px;
  padding: 12px;
  background: #1748c8;
  color: #fff;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .62rem;
  font-weight: 900;
  letter-spacing: .14em;
  text-transform: uppercase;
  cursor: pointer;
  box-shadow: 0 12px 24px rgba(23,72,200,.22);
`;

const SecondaryButton = styled.button`
  width: 100%;
  margin-top: 8px;
  border: 1px solid #dbe3ef;
  border-radius: 8px;
  padding: 11px;
  background: #fff;
  color: #64748b;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .56rem;
  font-weight: 900;
  letter-spacing: .12em;
  text-transform: uppercase;
  cursor: pointer;
`;

const KpiGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
`;

const Kpi = styled(Card)`
  padding: 13px;
`;

const KpiLabel = styled.div`
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .5rem;
  font-weight: 900;
  letter-spacing: .13em;
  text-transform: uppercase;
  color: #64748b;
`;

const KpiValue = styled.div`
  margin-top: 8px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: 1.35rem;
  font-weight: 900;
  color: ${(p) => p.$tone || '#0f172a'};
`;

const KpiSub = styled.div`
  margin-top: 5px;
  font-size: .62rem;
  line-height: 1.4;
  color: #64748b;
`;

const TwinCard = styled(Card)`
  min-height: 0;
  flex: 1;
  position: relative;
`;

const TwinStage = styled.div`
  position: absolute;
  inset: 45px 0 0;
  background: #f8fafc;
`;

const TwinOverlay = styled.div`
  position: absolute;
  left: 14px;
  bottom: 14px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  z-index: 3;
`;

const OverlayBadge = styled.div`
  border: 1px solid #dbe3ef;
  background: rgba(255,255,255,.9);
  border-radius: 7px;
  padding: 8px 10px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .52rem;
  font-weight: 900;
  color: ${(p) => p.$tone || '#1748c8'};
`;

const MiddleTop = styled.div`
  display: grid;
  grid-template-columns: 1.2fr .8fr;
  gap: 14px;
  min-height: 210px;
`;

const ModelBody = styled.div`
  padding: 14px;
`;

const ModelName = styled.div`
  font-size: 1rem;
  font-weight: 850;
  letter-spacing: -.025em;
`;

const ModelCopy = styled.div`
  margin-top: 8px;
  font-size: .73rem;
  line-height: 1.6;
  color: #475569;
`;

const MetricRow = styled.div`
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 13px;
`;

const Metric = styled.div`
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  border-radius: 8px;
  padding: 10px;
`;

const MetricLabel = styled.div`
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .48rem;
  font-weight: 900;
  letter-spacing: .12em;
  color: #64748b;
`;

const MetricValue = styled.div`
  margin-top: 7px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .94rem;
  font-weight: 900;
  color: #0f172a;
`;

const Pipeline = styled.div`
  padding: 14px;
`;

const PipeStep = styled.div`
  display: grid;
  grid-template-columns: 22px 1fr;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid #eef2f7;

  &:last-child {
    border-bottom: 0;
  }
`;

const StepIndex = styled.div`
  width: 22px;
  height: 22px;
  border-radius: 6px;
  display: grid;
  place-items: center;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1748c8;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .56rem;
  font-weight: 900;
`;

const StepTitle = styled.div`
  font-size: .72rem;
  font-weight: 850;
`;

const StepDesc = styled.div`
  margin-top: 3px;
  font-size: .62rem;
  line-height: 1.45;
  color: #64748b;
`;

const RiskList = styled.div`
  padding: 8px 14px 14px;
`;

const RiskRow = styled.div`
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 10px;
  padding: 11px 0;
  border-bottom: 1px solid #eef2f7;

  &:last-child {
    border-bottom: 0;
  }
`;

const RiskName = styled.div`
  font-size: .72rem;
  font-weight: 850;
`;

const RiskDesc = styled.div`
  margin-top: 3px;
  font-size: .62rem;
  color: #64748b;
`;

const RiskBadge = styled.div`
  align-self: start;
  border: 1px solid ${(p) => p.$danger ? '#fecaca' : p.$warn ? '#fde68a' : '#bbf7d0'};
  background: ${(p) => p.$danger ? '#fef2f2' : p.$warn ? '#fffbeb' : '#f0fdf4'};
  color: ${(p) => p.$danger ? '#dc2626' : p.$warn ? '#b45309' : '#059669'};
  border-radius: 999px;
  padding: 5px 8px;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: .52rem;
  font-weight: 900;
`;

const ActionGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 14px;
`;

const ActionCard = styled.button`
  border: 1px solid #dbe3ef;
  background: #fff;
  border-radius: 9px;
  padding: 13px;
  text-align: left;
  cursor: pointer;
  transition: transform .16s, border-color .16s, box-shadow .16s;

  &:hover {
    transform: translateY(-2px);
    border-color: #93c5fd;
    box-shadow: 0 12px 24px rgba(15,23,42,.08);
  }
`;

const ActionTitle = styled.div`
  font-size: .76rem;
  font-weight: 850;
  color: #0f172a;
`;

const ActionDesc = styled.div`
  margin-top: 6px;
  font-size: .62rem;
  line-height: 1.45;
  color: #64748b;
`;

const RightColumn = styled(Column)`
  @media (max-width: 1180px) {
    display: none;
  }
`;

const BootLine = styled.div`
  margin-top: 10px;
  height: 3px;
  background: #e2e8f0;
  border-radius: 999px;
  overflow: hidden;

  &::after {
    content: '';
    display: block;
    height: 100%;
    background: ${(p) => p.$tone || '#1748c8'};
    transform-origin: left;
    animation: ${boot} .8s .15s cubic-bezier(.34,1.2,.64,1) both;
  }
`;

const fallback = {
  prediction: {
    rulValue: 132,
    rulUnit: 'hours',
    rulBasis: 'mock_demo',
    state: 'Watch',
    confidence: 84,
    modelVersion: 'local-fallback',
    topFactors: [
      { label: 'Vibration slope', impact: 42 },
      { label: 'Thermal drift', impact: 26 },
      { label: 'Load variance', impact: 19 },
    ],
  },
  modelReadiness: {
    model: 'GradientBoostingRegressor RUL model',
    validation: { mae: null, rmse: null, r2: null, unit: null },
  },
  asset: { healthScore: 78, status: 'warning' },
};

export default function WelcomePage({ user, onLogout }) {
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState(null);
  const [backendState, setBackendState] = useState('checking');

  useEffect(() => {
    const controller = new AbortController();
    fetchDashboard('overall', { signal: controller.signal })
      .then((payload) => {
        setDashboard(payload);
        setBackendState('live');
      })
      .catch(() => {
        setDashboard(null);
        setBackendState('fallback');
      });
    return () => controller.abort();
  }, []);

  const data = dashboard || fallback;
  const prediction = data.prediction || fallback.prediction;
  const model = data.modelReadiness || fallback.modelReadiness;
  const health = dashboard ? data.asset?.healthScore : fallback.asset.healthScore;
  const userName = useMemo(() => {
    if (!user || user.email === 'guest') return 'Review Guest';
    return (user.email.split('@')[0] || 'Operator')
      .replace(/[._-]/g, ' ')
      .replace(/\b\w/g, (char) => char.toUpperCase());
  }, [user]);

  const isLive = backendState === 'live';
  const isChecking = backendState === 'checking';
  const stateTone = prediction.state === 'Impaired' ? '#dc2626' : prediction.state === 'Healthy' ? '#059669' : '#d97706';

  const pipeline = [
    ['Firestore DB', 'Firebase stores machine, telemetry, prediction, maintenance and model run collections.'],
    ['Feature Layer', 'Missing fill, robust clipping, rolling median, slopes and variance features.'],
    ['RUL Inference', `${model.model} returns model-backed remaining useful life and confidence.`],
    ['Operator Action', 'Dashboard explains top factors; the API schedules hour-based predictions only.'],
  ];

  const actions = [
    ['Open Dashboard', 'View live RUL, health, telemetry charts and backend model metrics.', '/overall/dashboard'],
    ['Inspect Line 3', 'Jump to the highest-risk line and review palletizer degradation.', '/line3/dashboard'],
    ['Run Simulators', 'Use planning calculators honestly separated from the trained AI model.', '/overall/ai-prediction'],
    ['Maintenance Schedule', 'Review RUL units before planning a maintenance action.', '/overall/maintenance'],
  ];

  return (
    <Root>
      <TopBar>
        <Brand>
          <BrandMark>SR</BrandMark>
          <div>
            <BrandText>SurpRice Command Center</BrandText>
            <UserRole>Digital Twin · Predictive Maintenance</UserRole>
          </div>
        </Brand>
        <TopDivider />
        <StatusRail>
          <StatusPill><LiveDot /> {isLive ? 'Backend live' : isChecking ? 'Checking backend' : 'Local fallback'}</StatusPill>
          <StatusPill>{prediction.modelVersion || 'model pending'}</StatusPill>
          <StatusPill $warn={prediction.state !== 'Healthy'}><LiveDot $warn={prediction.state !== 'Healthy'} /> RUL {formatRul(prediction)} · {prediction.state}</StatusPill>
          <StatusPill>Firebase · Telemetry · Predictions</StatusPill>
        </StatusRail>
        <UserBlock>
          <Avatar>{userName.slice(0, 1)}</Avatar>
          <div>
            <UserName>{userName}</UserName>
            <UserRole>{user?.email === 'guest' ? 'Reviewer' : 'Operator'}</UserRole>
          </div>
        </UserBlock>
      </TopBar>

      <Main>
        <Column>
          <OverviewCard $delay={0}>
            <Greeting>Authenticated session</Greeting>
            <BigName>Welcome, {userName}</BigName>
            <OverviewCopy>
              This is now a full-stack predictive maintenance app: React frontend,
              FastAPI backend, Firebase database, trained RUL model and model-backed
              dashboard inference.
            </OverviewCopy>
            <PrimaryButton onClick={() => navigate('/overall/dashboard')}>Enter Dashboard</PrimaryButton>
            <SecondaryButton onClick={onLogout}>Sign Out</SecondaryButton>
          </OverviewCard>

          <KpiGrid>
            <Kpi $delay={0.04}>
              <KpiLabel>Factory Health</KpiLabel>
              <KpiValue $tone={health == null || health < 70 ? '#d97706' : '#059669'}>{health == null ? 'N/A' : `${health}%`}</KpiValue>
              <KpiSub>Aggregated from machine-level predictions.</KpiSub>
              <BootLine $tone={health < 70 ? '#d97706' : '#059669'} />
            </Kpi>
            <Kpi $delay={0.08}>
              <KpiLabel>RUL Forecast</KpiLabel>
              <KpiValue $tone={stateTone}>{formatRul(prediction)}</KpiValue>
              <KpiSub>{rulBasisLabel(prediction.rulBasis)}</KpiSub>
              <BootLine $tone={stateTone} />
            </Kpi>
            <Kpi $delay={0.12}>
              <KpiLabel>Model Confidence</KpiLabel>
              <KpiValue $tone="#1748c8">{prediction.confidence == null ? 'N/A' : `${prediction.confidence}%`}</KpiValue>
              <KpiSub>Derived from current telemetry quality.</KpiSub>
              <BootLine />
            </Kpi>
            <Kpi $delay={0.16}>
              <KpiLabel>Database</KpiLabel>
              <KpiValue $tone="#7c3aed">Firebase</KpiValue>
              <KpiSub>Machines, telemetry, predictions, actions, runs.</KpiSub>
              <BootLine $tone="#7c3aed" />
            </Kpi>
          </KpiGrid>
        </Column>

        <Column>
          <MiddleTop>
            <Card $delay={0.1}>
              <CardHead>
                <CardTitle>AI Model Readiness</CardTitle>
                <CardMeta>{isLive ? 'API verified' : 'fallback view'}</CardMeta>
              </CardHead>
              <ModelBody>
                <ModelName>{model.model}</ModelName>
                <ModelCopy>
                  The backend loads a persisted RUL regressor and returns prediction,
                  change-point, top factors and validation metrics through `/api/dashboard`.
                </ModelCopy>
                <MetricRow>
                  <Metric>
                    <MetricLabel>MAE</MetricLabel>
                    <MetricValue>{formatRulMetric(model.validation?.mae, model.validation?.unit)}</MetricValue>
                  </Metric>
                  <Metric>
                    <MetricLabel>RMSE</MetricLabel>
                    <MetricValue>{formatRulMetric(model.validation?.rmse, model.validation?.unit)}</MetricValue>
                  </Metric>
                  <Metric>
                    <MetricLabel>R2</MetricLabel>
                    <MetricValue>{model.validation?.r2 ?? '--'}</MetricValue>
                  </Metric>
                </MetricRow>
              </ModelBody>
            </Card>

            <Card $delay={0.14}>
              <CardHead>
                <CardTitle>Top Risk Factors</CardTitle>
                <CardMeta>Explainability</CardMeta>
              </CardHead>
              <RiskList>
                {(prediction.topFactors || []).map((factor) => (
                  <RiskRow key={factor.label}>
                    <div>
                      <RiskName>{factor.label}</RiskName>
                      <RiskDesc>Feature impact from current inference window.</RiskDesc>
                    </div>
                    <RiskBadge $danger={factor.impact > 75} $warn={factor.impact > 40}>
                      {factor.impact}%
                    </RiskBadge>
                  </RiskRow>
                ))}
              </RiskList>
            </Card>
          </MiddleTop>

          <TwinCard $delay={0.18}>
            <CardHead>
              <CardTitle>Factory Digital Twin</CardTitle>
              <CardMeta>3 lines · 12 machines · live status overlay</CardMeta>
            </CardHead>
            <TwinStage>
              <LightweightFactoryTwin mId="overall" />
            </TwinStage>
            <TwinOverlay>
              <OverlayBadge>Telemetry mapped to assets</OverlayBadge>
              <OverlayBadge $tone={stateTone}>Worst RUL {formatRul(prediction)}</OverlayBadge>
              <OverlayBadge $tone="#059669">Backend {isLive ? 'connected' : 'optional'}</OverlayBadge>
            </TwinOverlay>
          </TwinCard>
        </Column>

        <RightColumn>
          <Card $delay={0.2}>
            <CardHead>
              <CardTitle>Backend Pipeline</CardTitle>
              <CardMeta>What judges can inspect</CardMeta>
            </CardHead>
            <Pipeline>
              {pipeline.map(([title, desc], index) => (
                <PipeStep key={title}>
                  <StepIndex>{index + 1}</StepIndex>
                  <div>
                    <StepTitle>{title}</StepTitle>
                    <StepDesc>{desc}</StepDesc>
                  </div>
                </PipeStep>
              ))}
            </Pipeline>
          </Card>

          <Card $delay={0.24}>
            <CardHead>
              <CardTitle>Operator Routes</CardTitle>
              <CardMeta>Start work</CardMeta>
            </CardHead>
            <div style={{ padding: 14 }}>
              <ActionGrid>
                {actions.map(([title, desc, path]) => (
                  <ActionCard key={title} onClick={() => navigate(path)}>
                    <ActionTitle>{title}</ActionTitle>
                    <ActionDesc>{desc}</ActionDesc>
                  </ActionCard>
                ))}
              </ActionGrid>
            </div>
          </Card>
        </RightColumn>
      </Main>
    </Root>
  );
}
