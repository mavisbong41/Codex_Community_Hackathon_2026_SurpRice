import React from 'react';
import styled, { css, keyframes } from 'styled-components';
import { T } from '../../styles/theme';

const beltFlow = keyframes`
  from { background-position: 0 0; }
  to { background-position: 34px 0; }
`;

const sensorPulse = keyframes`
  0%, 100% { transform: scale(1); opacity: .95; }
  50% { transform: scale(1.18); opacity: .5; }
`;

const armSweep = keyframes`
  0%, 100% { transform: rotate(-18deg); }
  50% { transform: rotate(10deg); }
`;

const bagTravel = keyframes`
  from { transform: translateX(-12px) translateZ(22px); }
  to { transform: translateX(34px) translateZ(22px); }
`;

const TwinRoot = styled.div`
  position: absolute;
  inset: 0;
  overflow: hidden;
  background:
    linear-gradient(180deg, rgba(248,250,252,.98), rgba(232,238,247,.96)),
    radial-gradient(circle at 18% 20%, rgba(37,99,235,.16), transparent 34%),
    radial-gradient(circle at 82% 72%, rgba(5,150,105,.13), transparent 34%);
  perspective: 980px;
`;

const CeilingGrid = styled.div`
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(148,163,184,.12) 1px, transparent 1px),
    linear-gradient(90deg, rgba(148,163,184,.12) 1px, transparent 1px);
  background-size: 42px 42px;
  mask-image: linear-gradient(to bottom, black, transparent 72%);
  pointer-events: none;
`;

const FactoryFloor = styled.div`
  position: absolute;
  left: 2%;
  right: 2%;
  top: 6%;
  bottom: 6%;
  transform: rotateX(56deg) rotateZ(-33deg) scale(.92);
  transform-style: preserve-3d;
  border-radius: 20px;
  background:
    linear-gradient(90deg, rgba(148,163,184,.22) 1px, transparent 1px),
    linear-gradient(rgba(148,163,184,.2) 1px, transparent 1px),
    linear-gradient(135deg, #eef4fb, #dbe6f2);
  background-size: 36px 36px, 36px 36px, 100% 100%;
  border: 1px solid rgba(148,163,184,.38);
  box-shadow:
    0 38px 80px rgba(15,23,42,.2),
    inset 0 1px 0 rgba(255,255,255,.85);
`;

const FloorShadow = styled.div`
  position: absolute;
  inset: 10%;
  border-radius: 999px;
  background: radial-gradient(circle, rgba(37,99,235,.16), transparent 68%);
  filter: blur(12px);
`;

const Line = styled.div`
  position: absolute;
  left: 7%;
  right: 6%;
  top: ${(p) => p.$top}%;
  height: 18%;
  transform-style: preserve-3d;
`;

const MainConveyor = styled.div`
  position: absolute;
  left: 11%;
  right: 6%;
  top: 52%;
  height: 18px;
  border-radius: 999px;
  transform: translateZ(11px);
  background:
    repeating-linear-gradient(90deg, rgba(255,255,255,.75) 0 10px, rgba(15,118,110,.32) 10px 17px),
    linear-gradient(180deg, #0f766e, #134e4a);
  background-size: 34px 100%, 100% 100%;
  animation: ${beltFlow} 1.5s linear infinite;
  box-shadow: 0 9px 18px rgba(15,23,42,.22);

  &::before,
  &::after {
    content: '';
    position: absolute;
    top: -7px;
    width: 12px;
    height: 32px;
    border-radius: 999px;
    background: linear-gradient(180deg, #cbd5e1, #64748b);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.7);
  }

  &::before { left: -4px; }
  &::after { right: -4px; }
`;

const MachineStation = styled.button`
  position: absolute;
  left: ${(p) => p.$left}%;
  top: ${(p) => p.$top}%;
  width: ${(p) => p.$w}px;
  height: ${(p) => p.$h}px;
  border: 0;
  padding: 0;
  cursor: default;
  background: transparent;
  transform: translateZ(${(p) => (p.$active ? 48 : 30)}px);
  transform-style: preserve-3d;
  transition: transform .25s ease, filter .25s ease;
  filter: ${(p) => (p.$dim ? 'saturate(.72) opacity(.72)' : 'none')};

  ${(p) => p.$active && css`
    &::before {
      content: '';
      position: absolute;
      inset: -10px;
      border-radius: 14px;
      background: ${p.$warn ? 'rgba(217,119,6,.18)' : 'rgba(37,99,235,.15)'};
      box-shadow: 0 0 0 1px ${p.$warn ? 'rgba(217,119,6,.24)' : 'rgba(37,99,235,.2)'};
      transform: translateZ(-8px);
    }
  `}
`;

const Label = styled.div`
  position: absolute;
  left: 50%;
  top: -30px;
  transform: translateX(-50%) rotateZ(35deg) rotateX(-58deg);
  min-width: 92px;
  padding: 4px 7px;
  border-radius: 6px;
  background: rgba(255,255,255,.93);
  border: 1px solid rgba(221,227,239,.95);
  box-shadow: 0 8px 18px rgba(15,23,42,.1);
  color: #334155;
  font: 800 .48rem 'JetBrains Mono', monospace;
  letter-spacing: .06em;
  white-space: nowrap;
  text-transform: uppercase;
`;

const Sensor = styled.span`
  position: absolute;
  right: 8px;
  top: 8px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: ${(p) => p.$warn ? T.warning : T.success};
  box-shadow: 0 0 12px ${(p) => p.$warn ? T.warning : T.success};
  animation: ${(p) => p.$warn ? sensorPulse : 'none'} 1.15s ease-in-out infinite;
  z-index: 4;
`;

const SteelBase = styled.div`
  position: absolute;
  inset: auto 4px 0 4px;
  height: 28px;
  border-radius: 7px;
  background: linear-gradient(135deg, #94a3b8, #e2e8f0 52%, #64748b);
  box-shadow: 0 11px 18px rgba(15,23,42,.2), inset 0 1px 0 rgba(255,255,255,.6);
`;

const Hopper = styled.div`
  position: absolute;
  left: 14px;
  top: 2px;
  width: 46px;
  height: 44px;
  border-radius: 8px 8px 12px 12px;
  background:
    linear-gradient(135deg, #f59e0b, #fde68a 58%, #b45309);
  clip-path: polygon(8% 0, 92% 0, 72% 100%, 28% 100%);
  box-shadow: 0 8px 16px rgba(146,64,14,.2), inset 0 1px 0 rgba(255,255,255,.55);
`;

const RiceFlow = styled.div`
  position: absolute;
  left: 27px;
  top: 42px;
  width: 18px;
  height: 20px;
  border-radius: 0 0 9px 9px;
  background: repeating-linear-gradient(180deg, #fef3c7 0 3px, #f59e0b 3px 5px);
  opacity: .9;
`;

const Drum = styled.div`
  position: absolute;
  left: 12px;
  top: 12px;
  width: 58px;
  height: 36px;
  border-radius: 999px;
  background:
    radial-gradient(circle at 25% 35%, rgba(255,255,255,.75), transparent 16%),
    linear-gradient(135deg, #1d4ed8, #93c5fd 54%, #1e3a8a);
  box-shadow: 0 9px 16px rgba(30,64,175,.22), inset 0 0 0 2px rgba(255,255,255,.28);
`;

const PolishUnit = styled.div`
  position: absolute;
  right: 8px;
  top: 18px;
  width: 26px;
  height: 38px;
  border-radius: 6px;
  background: linear-gradient(135deg, #e2e8f0, #64748b);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.6);
`;

const BeltStation = styled.div`
  position: absolute;
  left: 0;
  top: 21px;
  width: 86px;
  height: 24px;
  border-radius: 999px;
  background:
    repeating-linear-gradient(90deg, rgba(255,255,255,.75) 0 8px, rgba(15,118,110,.25) 8px 13px),
    linear-gradient(180deg, #0f766e, #115e59);
  background-size: 30px 100%, 100% 100%;
  animation: ${beltFlow} 1.3s linear infinite;
  box-shadow: 0 10px 16px rgba(15,23,42,.2);
`;

const RiceBag = styled.div`
  position: absolute;
  left: ${(p) => p.$left || 16}px;
  top: ${(p) => p.$top || 8}px;
  width: 22px;
  height: 28px;
  border-radius: 6px 6px 9px 9px;
  background:
    linear-gradient(135deg, #fff7ed, #fed7aa 70%, #fb923c);
  border: 1px solid rgba(154,52,18,.18);
  box-shadow: 0 7px 10px rgba(154,52,18,.16);
  transform: translateZ(22px);

  &::after {
    content: 'RICE';
    position: absolute;
    left: 3px;
    top: 10px;
    color: #9a3412;
    font: 800 5px 'JetBrains Mono', monospace;
  }

  ${(p) => p.$moving && css`
    animation: ${bagTravel} 2.2s linear infinite;
  `}
`;

const BaggingTower = styled.div`
  position: absolute;
  left: 13px;
  top: 0;
  width: 38px;
  height: 54px;
  border-radius: 8px 8px 5px 5px;
  background: linear-gradient(135deg, #475569, #cbd5e1 55%, #334155);
  box-shadow: 0 10px 16px rgba(15,23,42,.2), inset 0 1px 0 rgba(255,255,255,.65);

  &::after {
    content: '';
    position: absolute;
    left: 9px;
    bottom: -12px;
    width: 20px;
    height: 18px;
    border-radius: 0 0 8px 8px;
    background: linear-gradient(180deg, #f59e0b, #fef3c7);
  }
`;

const RobotBase = styled.div`
  position: absolute;
  left: 24px;
  bottom: 0;
  width: 42px;
  height: 24px;
  border-radius: 9px;
  background: linear-gradient(135deg, #6d28d9, #c4b5fd);
  box-shadow: 0 10px 16px rgba(91,33,182,.22), inset 0 1px 0 rgba(255,255,255,.5);
`;

const RobotArm = styled.div`
  position: absolute;
  left: 43px;
  bottom: 20px;
  width: 15px;
  height: 58px;
  border-radius: 999px;
  background: linear-gradient(90deg, #7c3aed, #ddd6fe);
  transform-origin: bottom center;
  animation: ${armSweep} 2.9s ease-in-out infinite;
  box-shadow: 0 7px 12px rgba(91,33,182,.18);

  &::after {
    content: '';
    position: absolute;
    left: -10px;
    top: -12px;
    width: 34px;
    height: 12px;
    border-radius: 999px;
    background: linear-gradient(90deg, #4c1d95, #a78bfa);
  }
`;

const Pallet = styled.div`
  position: absolute;
  left: 3px;
  top: 35px;
  width: 28px;
  height: 28px;
  border-radius: 4px;
  background:
    repeating-linear-gradient(90deg, #92400e 0 5px, #b45309 5px 9px);
  box-shadow: 0 7px 12px rgba(146,64,14,.18);
`;

const Silo = styled.div`
  position: absolute;
  left: 2%;
  top: 9%;
  width: 52px;
  height: 78px;
  transform: translateZ(45px);
  border-radius: 26px 26px 10px 10px;
  background: linear-gradient(135deg, #e2e8f0, #f8fafc 45%, #94a3b8);
  box-shadow: 0 14px 22px rgba(15,23,42,.2), inset 0 1px 0 rgba(255,255,255,.8);

  &::after {
    content: '';
    position: absolute;
    left: 17px;
    bottom: -22px;
    border-left: 9px solid transparent;
    border-right: 9px solid transparent;
    border-top: 24px solid #94a3b8;
  }
`;

const Pipe = styled.div`
  position: absolute;
  left: 7%;
  top: 20%;
  width: 160px;
  height: 8px;
  transform: translateZ(40px) rotateZ(5deg);
  border-radius: 999px;
  background: linear-gradient(90deg, #94a3b8, #e2e8f0, #64748b);
  box-shadow: 0 7px 12px rgba(15,23,42,.16);
`;

const Overlay = styled.div`
  position: absolute;
  left: 14px;
  bottom: 14px;
  right: 14px;
  display: flex;
  justify-content: space-between;
  gap: 8px;
  pointer-events: none;
  z-index: 3;
`;

const Chip = styled.div`
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(255,255,255,.88);
  border: 1px solid rgba(221,227,239,.95);
  color: ${(p) => p.$warn ? T.warning : T.accent};
  font: 800 .52rem 'JetBrains Mono', monospace;
  letter-spacing: .08em;
  text-transform: uppercase;
  box-shadow: 0 8px 22px rgba(15,23,42,.08);
`;

const LINE_TOPS = [13, 41, 69];
const MACHINE_TYPES = [
  { type: 'husker', label: 'Paddy Husker', left: 12, top: 4, w: 76, h: 70 },
  { type: 'milling', label: 'Milling Unit', left: 34, top: 10, w: 88, h: 64 },
  { type: 'conveyor', label: 'Bag Conveyor', left: 53, top: 17, w: 96, h: 54 },
  { type: 'palletize', label: 'Palletizer', left: 72, top: 4, w: 82, h: 78 },
];

function normalizeMachineId(mId) {
  if (!mId || mId === 'overall') return null;
  const match = mId.match(/line(\d+)-(.+)/);
  if (!match) return null;
  return { line: Number(match[1]), type: match[2] };
}

function MachineBody({ type, warn }) {
  if (type === 'husker') {
    return (
      <>
        <SteelBase />
        <Hopper />
        <RiceFlow />
        <Sensor $warn={warn} />
      </>
    );
  }

  if (type === 'milling') {
    return (
      <>
        <SteelBase />
        <Drum />
        <PolishUnit />
        <Sensor $warn={warn} />
      </>
    );
  }

  if (type === 'conveyor') {
    return (
      <>
        <BeltStation />
        <RiceBag $moving />
        <RiceBag $left={52} $top={4} />
        <Sensor $warn={warn} />
      </>
    );
  }

  return (
    <>
      <Pallet />
      <RiceBag $left={6} $top={20} />
      <RiceBag $left={16} $top={10} />
      <RobotBase />
      <RobotArm />
      <Sensor $warn={warn} />
    </>
  );
}

export default function LightweightFactoryTwin({ mId = 'overall', showNewMachine = false }) {
  const active = normalizeMachineId(mId);
  const activeLine = active?.line;

  return (
    <TwinRoot aria-label="Lightweight data-driven rice factory twin">
      <CeilingGrid />
      <FactoryFloor>
        <FloorShadow />
        <Silo />
        <Pipe />
        {LINE_TOPS.map((top, lineIndex) => {
          const line = lineIndex + 1;
          const lineActive = !activeLine || activeLine === line;
          return (
            <Line key={line} $top={top}>
              <MainConveyor />
              {MACHINE_TYPES.map((machine) => {
                const isActive = active?.line === line && active?.type === machine.type;
                const warn = line === 3 && machine.type === 'palletize';
                return (
                  <MachineStation
                    key={`${line}-${machine.type}`}
                    data-label={`L${line} ${machine.label}`}
                    $left={machine.left}
                    $top={machine.top}
                    $w={machine.w}
                    $h={machine.h}
                    $active={isActive || (!active && lineActive)}
                    $dim={activeLine && activeLine !== line}
                    $warn={warn}
                  >
                    <MachineBody type={machine.type} warn={warn} />
                    <Label>L{line} {machine.label}</Label>
                  </MachineStation>
                );
              })}
            </Line>
          );
        })}

        {showNewMachine && (
          <MachineStation
            data-label="New Packaging Unit"
            $left={82}
            $top={80}
            $w={90}
            $h={74}
            $active
          >
            <BaggingTower />
            <BeltStation />
            <RiceBag $left={48} $top={20} />
            <Sensor />
            <Label>New Packaging Unit</Label>
          </MachineStation>
        )}
      </FactoryFloor>

      <Overlay>
        <Chip>Rice factory twin</Chip>
        <Chip>Husker · Milling · Packing</Chip>
        <Chip $warn>Edge-ready mode</Chip>
      </Overlay>
    </TwinRoot>
  );
}
