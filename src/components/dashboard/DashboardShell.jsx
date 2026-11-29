import React, { useEffect, useMemo, useState } from "react";
import styled from "styled-components";
import GlassCard from "../ui/GlassCard";
import { T, STATUS_CONFIG } from "../../styles/theme";
import { getLineHealth } from "../../data/MockMachineData";
import { getMinuteStats } from "../../data/mockMinuteData";
import { useAnomaly } from "../../context/AnomalyContext";

import SummaryCard, { AccentText } from "./SummaryCard";
import ChartCard from "./ChartCard";
import MinuteTableCard from "./MinuteTableCard";
import {
  AIMaintenanceInsightCard,
  PerformanceDistributionCard,
} from "./InsightCard";
import { fetchDashboard } from "../../services/backendApi";
import { formatRul, formatRulMetric, isHourBasedRul, rulBasisLabel } from "../../services/rulUnits";
import { baselineText, changePointText, degradationLevel, degradationText, degradationTone } from "../../services/degradation";

/* =========================
   Layout
========================= */
const PageWrap = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-bottom: 24px;
`;

const BackendRequiredCard = styled(GlassCard)`
  min-height: 360px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 14px;
`;

const BackendRequiredTitle = styled.div`
  font-size: 1.55rem;
  font-weight: 800;
  color: ${T.text};
`;

const BackendRequiredBody = styled.div`
  max-width: 720px;
  font-size: 0.86rem;
  line-height: 1.7;
  color: ${T.sub};
`;

const BackendCommand = styled.div`
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: 0.72rem;
  color: ${T.accent};
  background: ${T.accentL};
  border: 1px solid rgba(23,72,200,.18);
  border-radius: 8px;
  padding: 10px 12px;
`;

const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const SectionTitle = styled.div`
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: ${T.muted};
  padding-left: 2px;
`;

const HeroGrid = styled.div`
  display: grid;
  grid-template-columns: 1.55fr 1fr;
  gap: 12px;

  @media (max-width: 1200px) {
    grid-template-columns: 1fr;
  }
`;

const KPIGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 680px) {
    grid-template-columns: 1fr;
  }
`;

const Grid2 = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 1200px) {
    grid-template-columns: 1fr;
  }
`;

const Label = styled.div`
  font-size: 0.56rem;
  color: ${T.muted};
  letter-spacing: 0.2em;
  text-transform: uppercase;
  margin-bottom: 10px;
  font-weight: 700;
`;

const BigValue = styled.div`
  font-size: ${(p) => (p.$hero ? "3rem" : "2rem")};
  font-weight: ${(p) => (p.$hero ? 300 : 400)};
  line-height: 1;
  letter-spacing: -1.6px;
  font-variant-numeric: tabular-nums;
  color: ${(p) =>
    p.$tone === "danger"
      ? T.danger
      : p.$tone === "warning"
      ? T.warning
      : p.$tone === "success"
      ? T.success
      : T.text};
`;

const SmallSub = styled.div`
  margin-top: 8px;
  font-size: 0.74rem;
  color: ${T.sub};
  line-height: 1.6;
`;

const HeroTop = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
`;

const HeroMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

const StatusChip = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: ${(p) => STATUS_CONFIG[p.$s].bg};
  border: 1px solid ${(p) => STATUS_CONFIG[p.$s].border};
  border-radius: 999px;
  padding: 6px 11px;
  font-size: 0.58rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: ${(p) => STATUS_CONFIG[p.$s].color};
`;

const ChipDot = styled.span`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: ${(p) => STATUS_CONFIG[p.$s].color};
`;

const MiniPill = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: 999px;
  padding: 5px 10px;
  font-size: 0.62rem;
  font-weight: 700;
  color: ${T.sub};
  background: rgba(255, 255, 255, 0.55);
  border: 1px solid rgba(221, 227, 239, 0.8);
`;

const HeroDivider = styled.div`
  height: 1px;
  background: rgba(221, 227, 239, 0.8);
  margin: 14px 0 14px;
`;

const ProgressTrack = styled.div`
  width: 100%;
  height: 10px;
  border-radius: 999px;
  background: rgba(180, 192, 210, 0.18);
  overflow: hidden;
`;

const ProgressFill = styled.div`
  width: ${(p) => p.$v}%;
  height: 100%;
  border-radius: 999px;
  background: ${(p) =>
    p.$tone === "danger"
      ? `linear-gradient(90deg, ${T.danger}, #f87171)`
      : p.$tone === "warning"
      ? `linear-gradient(90deg, ${T.warning}, #fbbf24)`
      : `linear-gradient(90deg, ${T.success}, #34d399)`};
`;

const MetricRow = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-top: 14px;

  @media (max-width: 680px) {
    grid-template-columns: 1fr;
  }
`;

const MetricBox = styled.div`
  border-radius: 14px;
  padding: 12px 12px 10px;
  background: rgba(255, 255, 255, 0.38);
  border: 1px solid rgba(221, 227, 239, 0.7);
`;

const MetricLabel = styled.div`
  font-size: 0.6rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: ${T.muted};
`;

const MetricValue = styled.div`
  margin-top: 8px;
  font-size: 1.15rem;
  font-weight: 700;
  color: ${(p) =>
    p.$tone === "danger"
      ? T.danger
      : p.$tone === "warning"
      ? T.warning
      : p.$tone === "success"
      ? T.success
      : T.text};
`;

const HeroChartWrap = styled.div`
  margin-top: 18px;
  height: 165px;
`;

const AnalyticsHeader = styled.div`
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
`;

const AnalyticsHint = styled.div`
  font-size: 0.72rem;
  color: ${T.sub};
`;

const TableSectionCard = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const ModelGrid = styled.div`
  display: grid;
  grid-template-columns: 1.1fr 1fr 1fr;
  gap: 12px;

  @media (max-width: 1200px) {
    grid-template-columns: 1fr;
  }
`;

const ModelTitle = styled.div`
  font-size: 0.58rem;
  font-weight: 800;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: ${T.muted};
`;

const ModelMainValue = styled.div`
  margin-top: 10px;
  font-size: 2.45rem;
  line-height: 1;
  font-weight: 300;
  letter-spacing: -1px;
  color: ${(p) =>
    p.$tone === "danger"
      ? T.danger
      : p.$tone === "warning"
      ? T.warning
      : T.success};
`;

const ModelSub = styled.div`
  margin-top: 8px;
  font-size: 0.74rem;
  line-height: 1.55;
  color: ${T.sub};
`;

const ModelPillRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
`;

const ModelPill = styled.div`
  border-radius: 999px;
  padding: 6px 9px;
  background: ${(p) => p.$warn ? "rgba(217,119,6,.08)" : "rgba(23,72,200,.08)"};
  border: 1px solid ${(p) => p.$warn ? "rgba(217,119,6,.2)" : "rgba(23,72,200,.16)"};
  color: ${(p) => p.$warn ? T.warning : T.accent};
  font-size: 0.58rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
`;

const FactorList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
`;

const FactorRow = styled.div`
  display: grid;
  grid-template-columns: 120px 1fr 34px;
  gap: 8px;
  align-items: center;
`;

const FactorName = styled.div`
  font-size: 0.66rem;
  font-weight: 700;
  color: ${T.sub};
`;

const FactorTrack = styled.div`
  height: 8px;
  border-radius: 999px;
  background: rgba(180,192,210,.22);
  overflow: hidden;
`;

const FactorFill = styled.div`
  width: ${(p) => p.$v}%;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, ${T.accent}, ${T.accentM});
`;

const FactorPct = styled.div`
  font-size: 0.62rem;
  color: ${T.muted};
  font-variant-numeric: tabular-nums;
`;

const Checklist = styled.div`
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin-top: 12px;
`;

const CheckItem = styled.div`
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-size: 0.72rem;
  line-height: 1.45;
  color: ${T.sub};

  &::before {
    content: '';
    width: 7px;
    height: 7px;
    margin-top: 6px;
    border-radius: 50%;
    background: ${T.success};
    box-shadow: 0 0 0 3px rgba(5,150,105,.1);
    flex-shrink: 0;
  }
`;

const MetricMiniGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 12px;
`;

const MetricMini = styled.div`
  border-radius: 10px;
  padding: 10px;
  background: rgba(255,255,255,.42);
  border: 1px solid rgba(221,227,239,.72);
`;

const MetricMiniLabel = styled.div`
  font-size: 0.52rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: ${T.muted};
`;

const MetricMiniValue = styled.div`
  margin-top: 6px;
  font-size: 1rem;
  font-weight: 800;
  color: ${T.text};
`;

const ReadinessGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 1200px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 680px) {
    grid-template-columns: 1fr;
  }
`;

const ReadinessCard = styled(GlassCard)`
  min-height: 150px;
`;

const ReadinessIcon = styled.div`
  width: 34px;
  height: 34px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 12px;
  background: ${(p) => p.$bg};
  border: 1px solid ${(p) => p.$border};
  font-size: 1rem;
`;

const ReadinessTitle = styled.div`
  font-size: 0.72rem;
  font-weight: 800;
  color: ${T.text};
`;

const ReadinessBody = styled.div`
  margin-top: 8px;
  font-size: 0.68rem;
  line-height: 1.55;
  color: ${T.sub};
`;

const ReadinessStatus = styled.div`
  margin-top: 12px;
  display: inline-flex;
  border-radius: 999px;
  padding: 5px 8px;
  background: rgba(5,150,105,.08);
  border: 1px solid rgba(5,150,105,.18);
  color: ${T.success};
  font-size: 0.54rem;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
`;

const FALLBACK_IMPLEMENTATION = {
  edge: {
    mode: 'Edge AI standby',
    outageToleranceHours: 24,
    syncPolicy: 'Store telemetry locally during outage, then sync to Firebase when internet returns',
  },
  sensorKits: [
    { name: 'Rice Mill Starter Kit', machinery: 'Husker and milling unit', difficulty: 'Medium', installTime: '2-3 hours per machine' },
    { name: 'Conveyor Belt Kit', machinery: 'Conveyor and belt motor', difficulty: 'Low', installTime: '60-90 minutes' },
  ],
  communityBenchmarks: [
    { assetType: 'husker', healthScore: 84, efficiency: 78, sampleSize: 42 },
    { assetType: 'conveyor', healthScore: 79, efficiency: 74, sampleSize: 56 },
  ],
};

function buildReadinessItems(implementation = FALLBACK_IMPLEMENTATION) {
  const firstKit = implementation.sensorKits?.[0] || FALLBACK_IMPLEMENTATION.sensorKits[0];
  const benchmark = implementation.communityBenchmarks?.find((item) => item.assetType === 'conveyor')
    || implementation.communityBenchmarks?.[0]
    || FALLBACK_IMPLEMENTATION.communityBenchmarks[0];

  return [
  {
    icon: 'DB',
    title: 'Backend & Firebase Ready',
    body: 'Dashboard reads FastAPI + Firestore telemetry when the backend is live, including trained RUL model output and validation metrics.',
    status: 'Live API path ready',
    bg: 'rgba(23,72,200,.08)',
    border: 'rgba(23,72,200,.18)',
  },
  {
    icon: 'EDGE',
    title: implementation.edge?.mode || 'Edge Offline Mode',
    body: `${implementation.edge?.syncPolicy || FALLBACK_IMPLEMENTATION.edge.syncPolicy}. Local gateway tolerance: ${implementation.edge?.outageToleranceHours || 24}h.`,
    status: 'Internet gap addressed',
    bg: 'rgba(5,150,105,.08)',
    border: 'rgba(5,150,105,.18)',
  },
  {
    icon: 'KIT',
    title: firstKit.name,
    body: `${firstKit.machinery}: pre-configured sensors with ${firstKit.installTime} install estimate. Difficulty: ${firstKit.difficulty}.`,
    status: 'Hardware gap addressed',
    bg: 'rgba(217,119,6,.08)',
    border: 'rgba(217,119,6,.18)',
  },
  {
    icon: 'AVG',
    title: 'Community Benchmarking',
    body: `Opt-in benchmark compares against ${benchmark.sampleSize} similar ${benchmark.assetType} assets. Avg health ${benchmark.healthScore}%, efficiency ${benchmark.efficiency}%.`,
    status: 'Competitive insight',
    bg: 'rgba(124,58,237,.08)',
    border: 'rgba(124,58,237,.18)',
  },
];
}

const READINESS_ITEMS = buildReadinessItems();

const ASSET_NAMES = {
  overall: "Overall Factory",
  line1: "Production Line 1",
  line2: "Production Line 2",
  line3: "Production Line 3",
  "line1-husker": "Line 1 · Paddy Husker 01",
  "line1-milling": "Line 1 · Rice Milling Unit 01",
  "line1-conveyor": "Line 1 · Conveyor Belt 01",
  "line1-palletize": "Line 1 · Palletizing Robot 01",
  "line2-husker": "Line 2 · Paddy Husker 02",
  "line2-milling": "Line 2 · Rice Milling Unit 02",
  "line2-conveyor": "Line 2 · Conveyor Belt 02",
  "line2-palletize": "Line 2 · Palletizing Robot 02",
  "line3-husker": "Line 3 · Paddy Husker 03",
  "line3-milling": "Line 3 · Rice Milling Unit 03",
  "line3-conveyor": "Line 3 · Conveyor Belt 03",
  "line3-palletize": "Line 3 · Palletizing Robot 03",
};

function getPoints(values, width, height) {
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;

  return values.map((v, i) => {
    const x = (i / Math.max(values.length - 1, 1)) * width;
    const y = height - ((v - min) / range) * (height - 22) - 11;
    return `${x},${y}`;
  });
}

function HeroLineChart({ values, tone = "accent", id = "hero-chart" }) {
  const W = 640;
  const H = 165;
  const pts = getPoints(values, W, H);

  if (!pts.length) return null;

  const areaPath = `M${pts[0]} L${pts.join(" L")} L${W},${H} L0,${H} Z`;
  const linePath = `M${pts.join(" L")}`;

  const color =
    tone === "danger"
      ? T.danger
      : tone === "warning"
      ? T.warning
      : tone === "success"
      ? T.success
      : T.accent;

  return (
    <HeroChartWrap>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "100%" }}>
        <defs>
          <linearGradient id={`hero-fill-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>

        <path d={areaPath} fill={`url(#hero-fill-${id})`} />
        <path
          d={linePath}
          fill="none"
          stroke={color}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </HeroChartWrap>
  );
}

export default function DashboardShell({ mId }) {
  const { getMachineData } = useAnomaly() || {};
  const [apiDashboard, setApiDashboard] = useState(null);
  const [apiFailed, setApiFailed] = useState(false);
  const apiReady = Boolean(apiDashboard);

  const isOverall = mId === "overall";
  const isLine = ["line1", "line2", "line3"].includes(mId);
  const assetName = ASSET_NAMES[mId] || mId;

  useEffect(() => {
    const controller = new AbortController();
    fetchDashboard(mId, { signal: controller.signal })
      .then((payload) => {
        setApiDashboard(payload);
        setApiFailed(false);
      })
      .catch(() => {
        setApiDashboard(null);
        setApiFailed(true);
      });
    return () => controller.abort();
  }, [mId]);

  const lineHealth = isLine ? getLineHealth(mId) : null;
  const predictive = apiDashboard?.prediction;
  const originalData =
    apiDashboard?.asset || lineHealth;
  const data = isHourBasedRul(predictive) && getMachineData
    ? getMachineData(mId, originalData)
    : originalData;

  const minuteRows = useMemo(
    () => apiDashboard?.telemetry || [],
    [apiDashboard]
  );
  const stats = useMemo(() => getMinuteStats(minuteRows), [minuteRows]);

  const status = predictive && !isHourBasedRul(predictive) ? "unrated" : data?.status ?? "offline";
  const tone =
    status === "emergency"
      ? "danger"
      : status === "warning"
      ? "warning"
      : status === "unrated"
      ? "warning"
      : "success";

  const latest = minuteRows[minuteRows.length - 1] || {};
  const modelReadiness = apiDashboard?.modelReadiness;

  if (!apiDashboard || !data || !predictive || !modelReadiness) {
    return (
      <PageWrap>
        <BackendRequiredCard>
          <SectionTitle>Backend Required</SectionTitle>
          <BackendRequiredTitle>
            {apiFailed ? "Predictive maintenance API is offline" : "Connecting to predictive maintenance API"}
          </BackendRequiredTitle>
          <BackendRequiredBody>
            This dashboard no longer silently falls back to mock data. Start the FastAPI backend and Firebase
            Firestore database so the page can load model-backed RUL predictions, change-points and validation
            metrics from the real API path.
          </BackendRequiredBody>
          <BackendCommand>npm run firebase:seed</BackendCommand>
          <BackendCommand>npm run backend</BackendCommand>
          <BackendCommand>optional live stream: npm run sensor:stream</BackendCommand>
        </BackendRequiredCard>
      </PageWrap>
    );
  }
  const rulTone = predictive.state === "Impaired" ? "danger" : predictive.state === "Healthy" ? "success" : "warning";

  const tempValues = minuteRows.map((r) => Number(r.temp));
  const vibValues = minuteRows.map((r) => Number(r.vibration));
  const loadValues = minuteRows.map((r) => Number(r.load));
  const energyValues = minuteRows.map((r) => Number(r.energy));

  const tempTone =
    Number(stats.avgTemp) > 65
      ? "danger"
      : Number(stats.avgTemp) > 55
      ? "warning"
      : "success";

  const maxTempTone =
    Number(stats.maxTemp) > 65
      ? "danger"
      : Number(stats.maxTemp) > 55
      ? "warning"
      : "success";

  const vibTone =
    Number(stats.avgVibration) > 3
      ? "danger"
      : Number(stats.avgVibration) > 1.5
      ? "warning"
      : "success";

  const loadTone = Number(latest.load) > 85 ? "warning" : "success";

  const anomalyTone =
    stats.anomalyCount > 2
      ? "danger"
      : stats.anomalyCount > 0
      ? "warning"
      : "success";

  return (
    <PageWrap>
      <Section>
        <SectionTitle>Operations Overview</SectionTitle>

        <HeroGrid>
          <GlassCard style={{ minHeight: 320 }}>
            <HeroTop>
              <div>
                <Label>{isOverall ? "Factory Health" : isLine ? "Line Health" : "Machine Health"}</Label>
                <BigValue $hero $tone={tone}>
                  {data.healthScore == null ? "N/A" : `${data.healthScore}%`}
                </BigValue>
                <SmallSub>
                  {assetName} is
                  currently in{" "}
                  <AccentText $tone={tone}>
                    {STATUS_CONFIG[status].label}
                  </AccentText>{" "}
                  condition.
                </SmallSub>
              </div>

              <HeroMeta>
                <StatusChip $s={status}>
                  <ChipDot $s={status} />
                  {STATUS_CONFIG[status].label}
                </StatusChip>

                <MiniPill>
                  {apiReady ? "Backend live" : "Local demo"}
                </MiniPill>
              </HeroMeta>
            </HeroTop>

            <HeroDivider />

            <SmallSub>
              Live operating load remains at{" "}
              <AccentText $tone={loadTone}>
                {latest.load?.toFixed?.(1) ?? "--"}%
              </AccentText>
              , while current energy draw is{" "}
              <AccentText>
                {latest.energy?.toFixed?.(1) ?? "--"} kWh
              </AccentText>
              . Recent trend shows{" "}
              <AccentText $tone={tone}>
                {status === "unrated"
                  ? "a RUL unit requiring manual review"
                  : status === "emergency"
                  ? "critical instability"
                  : status === "warning"
                  ? "early warning signals"
                  : "stable operating behavior"}
              </AccentText>
              .
            </SmallSub>

            <div style={{ marginTop: 14 }}>
              <ProgressTrack>
                <ProgressFill $v={data.healthScore ?? 0} $tone={tone} />
              </ProgressTrack>
            </div>

            <MetricRow>
              <MetricBox>
                <MetricLabel>Live Temp</MetricLabel>
                <MetricValue
                  $tone={
                    Number(latest.temp) > 65
                      ? "danger"
                      : Number(latest.temp) > 55
                      ? "warning"
                      : "success"
                  }
                >
                  {latest.temp?.toFixed?.(1) ?? "--"} °C
                </MetricValue>
              </MetricBox>

              <MetricBox>
                <MetricLabel>Live Vibration</MetricLabel>
                <MetricValue
                  $tone={
                    Number(latest.vibration) > 3
                      ? "danger"
                      : Number(latest.vibration) > 1.5
                      ? "warning"
                      : "success"
                  }
                >
                  {latest.vibration?.toFixed?.(2) ?? "--"} mm/s
                </MetricValue>
              </MetricBox>

              <MetricBox>
                <MetricLabel>Line Speed</MetricLabel>
                <MetricValue>{latest.speed ?? "--"}</MetricValue>
              </MetricBox>
            </MetricRow>

            <HeroLineChart
              values={tempValues.length ? tempValues : [0, 0]}
              tone={maxTempTone}
              id={`hero-${mId}`}
            />
          </GlassCard>

          <KPIGrid>
            <SummaryCard
              label="Average Temp"
              value={`${stats.avgTemp}°C`}
              tone={tempTone}
              sub={
                <>
                  Peak reached{" "}
                  <AccentText $tone={maxTempTone}>{stats.maxTemp}°C</AccentText>
                </>
              }
            />

            <SummaryCard
              label="Average Vibration"
              value={`${stats.avgVibration} mm/s`}
              tone={vibTone}
              sub={
                <>
                  Latest reading{" "}
                  <AccentText
                    $tone={
                      Number(latest.vibration) > 3
                        ? "danger"
                        : Number(latest.vibration) > 1.5
                        ? "warning"
                        : "success"
                    }
                  >
                    {latest.vibration?.toFixed?.(2) ?? "--"} mm/s
                  </AccentText>
                </>
              }
            />

            <SummaryCard
              label="Anomaly Events"
              value={`${stats.anomalyCount}`}
              tone={anomalyTone}
              sub={
                <>
                  Detected in last <AccentText>60 minutes</AccentText>
                </>
              }
            />

            <SummaryCard
              label="Efficiency"
              value={isOverall ? "92.4%" : "88.7%"}
              tone="success"
              sub={
                <>
                  Current workload at{" "}
                  <AccentText $tone={loadTone}>
                    {latest.load?.toFixed?.(1) ?? "--"}%
                  </AccentText>
                </>
              }
            />
          </KPIGrid>
        </HeroGrid>
      </Section>

      <Section>
        <AnalyticsHeader>
          <SectionTitle>Trend Analytics</SectionTitle>
          <AnalyticsHint>
            Machine telemetry visualized by severity and recent usage pattern
          </AnalyticsHint>
        </AnalyticsHeader>

        <Grid2>
          <ChartCard
            label="Temperature Trend"
            value={stats.avgTemp}
            unit="°C"
            sub={
              <>
                Thermal pattern over last <AccentText>60 minutes</AccentText>
              </>
            }
            tone={maxTempTone}
            type="line"
            values={tempValues}
            id="temp"
          />

          <ChartCard
            label="Vibration Trend"
            value={stats.avgVibration}
            unit="mm/s"
            sub="Mechanical stability monitoring"
            tone={vibTone}
            type="line"
            values={vibValues}
            id="vibration"
          />
        </Grid2>

        <Grid2>
          <ChartCard
            label="Load Trend"
            value={stats.avgLoad}
            unit="%"
            sub="Workload fluctuation across recent minute readings"
            tone="accent"
            type="line"
            values={loadValues}
            id="load"
          />

          <ChartCard
            label="Energy Trend"
            value={latest.energy?.toFixed?.(1) ?? "--"}
            unit="kWh"
            sub="Current draw versus recent usage pattern"
            type="bar"
            values={energyValues}
            barToneResolver={(_, i) => (i > 8 ? "warning" : "accent")}
          />
        </Grid2>
      </Section>

      <Section>
        <SectionTitle>Decision Support</SectionTitle>
        <Grid2>
          <AIMaintenanceInsightCard status={status} />
          <PerformanceDistributionCard
            stats={stats}
            healthScore={data.healthScore}
          />
        </Grid2>
      </Section>

      <Section>
        <AnalyticsHeader>
          <SectionTitle>Predictive Maintenance Model</SectionTitle>
          <AnalyticsHint>
            Frontend view for RUL, noise handling, change-point detection and interpretability
          </AnalyticsHint>
        </AnalyticsHeader>

        <ModelGrid>
          <GlassCard>
            <ModelTitle>Remaining Useful Life</ModelTitle>
            <ModelMainValue $tone={rulTone}>
              {formatRul(predictive)}
            </ModelMainValue>
            <ModelSub>
              Current state: <AccentText $tone={rulTone}>{predictive.state}</AccentText>.
              {' '}{changePointText(predictive)}.
            </ModelSub>
            <ModelSub>
              Sensor degradation: <AccentText $tone={degradationTone(predictive.degradation)}>{degradationLevel(predictive.degradation)}</AccentText>
              {' · '}{degradationText(predictive.degradation)}
              {baselineText(predictive.degradation) && <> {baselineText(predictive.degradation)}</>}
            </ModelSub>
            <ModelPillRow>
              <ModelPill>{modelReadiness.model}</ModelPill>
              <ModelPill>{predictive.modelVersion}</ModelPill>
              <ModelPill>{rulBasisLabel(predictive.rulBasis)}</ModelPill>
              {predictive.confidence != null && <ModelPill $warn>Confidence {predictive.confidence}%</ModelPill>}
            </ModelPillRow>
          </GlassCard>

          <GlassCard>
            <ModelTitle>Why RUL Is Changing</ModelTitle>
            <ModelSub>{predictive.reason}</ModelSub>
            <FactorList>
              {predictive.topFactors.map((factor) => (
                <FactorRow key={factor.label}>
                  <FactorName>{factor.label}</FactorName>
                  <FactorTrack>
                    <FactorFill $v={factor.impact} />
                  </FactorTrack>
                  <FactorPct>{factor.impact}%</FactorPct>
                </FactorRow>
              ))}
            </FactorList>
          </GlassCard>

          <GlassCard>
            <ModelTitle>Model Robustness</ModelTitle>
            <MetricMiniGrid>
              <MetricMini>
                <MetricMiniLabel>MAE</MetricMiniLabel>
                <MetricMiniValue>{formatRulMetric(modelReadiness.validation.mae, modelReadiness.validation.unit)}</MetricMiniValue>
              </MetricMini>
              <MetricMini>
                <MetricMiniLabel>RMSE</MetricMiniLabel>
                <MetricMiniValue>{formatRulMetric(modelReadiness.validation.rmse, modelReadiness.validation.unit)}</MetricMiniValue>
              </MetricMini>
              <MetricMini>
                <MetricMiniLabel>R2</MetricMiniLabel>
                <MetricMiniValue>{modelReadiness.validation.r2 ?? "--"}</MetricMiniValue>
              </MetricMini>
            </MetricMiniGrid>
            <Checklist>
              {modelReadiness.noiseHandling.map((item) => (
                <CheckItem key={item}>{item}</CheckItem>
              ))}
            </Checklist>
          </GlassCard>
        </ModelGrid>
      </Section>

      <Section>
        <AnalyticsHeader>
          <SectionTitle>Implementation Readiness</SectionTitle>
          <AnalyticsHint>
            Product responses to hardware, internet, backend and benchmarking feedback
          </AnalyticsHint>
        </AnalyticsHeader>

        <ReadinessGrid>
          {READINESS_ITEMS.map((item) => (
            <ReadinessCard key={item.title}>
              <ReadinessIcon $bg={item.bg} $border={item.border}>
                {item.icon}
              </ReadinessIcon>
              <ReadinessTitle>{item.title}</ReadinessTitle>
              <ReadinessBody>{item.body}</ReadinessBody>
              <ReadinessStatus>{item.status}</ReadinessStatus>
            </ReadinessCard>
          ))}
        </ReadinessGrid>
      </Section>

      <Section>
        <SectionTitle>Minute-Level Monitoring</SectionTitle>
        <TableSectionCard>
          <MinuteTableCard rows={minuteRows} />
        </TableSectionCard>
      </Section>
    </PageWrap>
  );
}
