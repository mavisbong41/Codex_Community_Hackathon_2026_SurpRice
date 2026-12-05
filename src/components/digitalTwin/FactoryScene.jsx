import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  ContactShadows,
  Environment,
  Grid,
  Html,
  OrbitControls,
  RoundedBox,
  useGLTF,
} from '@react-three/drei';
import * as THREE from 'three';
import { SkeletonUtils } from 'three-stdlib';
import { CLEARANCE, buildOccupancy, checkFit, markObstacle, nearestFit } from '../../services/placement';
import styled from 'styled-components';

const MODEL_URL = '/models/factory_line.glb';
const LANE_SPACING = 4.6;
const SNAP = 0.25;
const MODEL_SCALE = 0.58;
const CLEARANCE_LABEL = `${Math.round(CLEARANCE * 100)} cm`;

const CAMERA_PRESETS = {
  factory: { label: 'Full Factory', position: [13.2, 8.2, 13.6], target: [6.6, 0.4, 1.5] },
  line1: { label: 'Line 1', position: [12.4, 5.4, 0.2], target: [6.8, 0.35, -LANE_SPACING + 1.6] },
  line2: { label: 'Line 2', position: [12.4, 5.4, 4.8], target: [6.8, 0.35, 1.6] },
  line3: { label: 'Line 3', position: [12.4, 5.4, 9.4], target: [6.8, 0.35, LANE_SPACING + 1.6] },
};

const LANES = [
  { id: 'line1', label: 'Line 1', z: -LANE_SPACING, tone: '#38bdf8' },
  { id: 'line2', label: 'Line 2', z: 0, tone: '#22c55e' },
  { id: 'line3', label: 'Line 3', z: LANE_SPACING, tone: '#f59e0b' },
];

const MACHINE_LAYOUT = [
  { type: 'husker', label: 'Paddy Husker', x: 0.2, z: -0.1, size: [1.7, 2.1] },
  { type: 'milling', label: 'Rice Milling Unit', x: 4.7, z: 2.55, size: [2.45, 1.75] },
  { type: 'conveyor', label: 'Conveyor Belt', x: 7.45, z: 3.05, size: [4.35, 1.1] },
  { type: 'palletize', label: 'Palletizing Robot', x: 9.2, z: 2.55, size: [1.65, 1.75] },
];

const MACHINE_FOOTPRINTS = {
  husker: { w: 1.7, d: 1.55 },
  milling: { w: 2.1, d: 1.7 },
  conveyor: { w: 3.4, d: 1.05 },
  palletize: { w: 2.8, d: 2.3 },
};

const Shell = styled.div`
  position: absolute;
  inset: 0;
  overflow: hidden;
  background:
    radial-gradient(circle at 18% 18%, rgba(59,130,246,.14), transparent 26%),
    radial-gradient(circle at 86% 74%, rgba(14,165,233,.12), transparent 28%),
    linear-gradient(180deg, #eef4fb 0%, #dbe4ef 100%);
`;

const TopHud = styled.div`
  position: absolute;
  left: 320px;
  right: 16px;
  bottom: 16px;
  z-index: 8;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  pointer-events: none;

  @media (max-width: 980px) {
    left: 16px;
    bottom: 54px;
  }
`;

const PresetBar = styled.div`
  display: flex;
  gap: 7px;
  padding: 6px;
  border-radius: 8px;
  background: rgba(255,255,255,.78);
  border: 1px solid rgba(226,232,240,.9);
  box-shadow: 0 12px 30px rgba(15,23,42,.12);
  backdrop-filter: blur(16px);
  pointer-events: auto;
`;

const PresetButton = styled.button`
  border: 0;
  border-radius: 6px;
  padding: 7px 10px;
  cursor: pointer;
  background: ${(p) => p.$active ? 'linear-gradient(135deg,#1748C8,#3B6EF0)' : 'transparent'};
  color: ${(p) => p.$active ? '#fff' : '#475569'};
  font: 800 .58rem 'JetBrains Mono', monospace;
  letter-spacing: .08em;
  text-transform: uppercase;
`;

const StatusHud = styled.div`
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  justify-content: flex-end;
`;

const HudChip = styled.div`
  padding: 7px 9px;
  border-radius: 6px;
  background: rgba(255,255,255,.8);
  border: 1px solid rgba(226,232,240,.92);
  box-shadow: 0 10px 26px rgba(15,23,42,.1);
  color: ${(p) => p.$warn ? '#d97706' : '#1748C8'};
  font: 800 .54rem 'JetBrains Mono', monospace;
  letter-spacing: .08em;
  text-transform: uppercase;
`;

const PlacementModePill = styled.div`
  position: absolute;
  left: 18px;
  bottom: 58px;
  z-index: 9;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 8px;
  background: rgba(236,253,245,.9);
  border: 1px solid rgba(34,197,94,.28);
  box-shadow: 0 14px 34px rgba(15,23,42,.12);
  color: #15803d;
  font: 900 .55rem 'JetBrains Mono', monospace;
  letter-spacing: .1em;
  text-transform: uppercase;
  pointer-events: none;
`;

const PlacementLegend = styled.div`
  position: absolute;
  left: 18px;
  top: 72px;
  z-index: 9;
  max-width: 280px;
  padding: 12px 13px;
  border-radius: 10px;
  background: rgba(255,255,255,.84);
  border: 1px solid rgba(226,232,240,.95);
  box-shadow: 0 16px 38px rgba(15,23,42,.14);
  backdrop-filter: blur(18px);
  color: #334155;
`;

const PlacementLegendTitle = styled.div`
  color: #0f172a;
  font-size: .72rem;
  font-weight: 900;
`;

const PlacementLegendBody = styled.div`
  margin-top: 6px;
  color: #64748b;
  font-size: .62rem;
  line-height: 1.45;
`;

const DetailPanel = styled.div`
  position: absolute;
  right: 16px;
  top: 72px;
  z-index: 9;
  width: 260px;
  padding: 14px;
  border-radius: 12px;
  background: rgba(255,255,255,.86);
  border: 1px solid rgba(226,232,240,.95);
  box-shadow: 0 18px 42px rgba(15,23,42,.16);
  backdrop-filter: blur(18px);
`;

const DetailEyebrow = styled.div`
  color: #1748C8;
  font: 800 .52rem 'JetBrains Mono', monospace;
  letter-spacing: .16em;
  text-transform: uppercase;
`;

const DetailTitle = styled.div`
  margin-top: 7px;
  font-size: .95rem;
  font-weight: 800;
  color: #0f172a;
`;

const DetailGrid = styled.div`
  margin-top: 12px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
`;

const DetailMetric = styled.div`
  border-radius: 8px;
  padding: 9px;
  background: rgba(248,250,252,.86);
  border: 1px solid rgba(226,232,240,.92);
`;

const MetricLabel = styled.div`
  color: #64748b;
  font: 800 .46rem 'JetBrains Mono', monospace;
  letter-spacing: .12em;
  text-transform: uppercase;
`;

const MetricValue = styled.div`
  margin-top: 5px;
  color: ${(p) => p.$warn ? '#d97706' : '#0f172a'};
  font-size: .78rem;
  font-weight: 800;
`;

function ProductionLane({ lane, selectedId, onSelect, statuses, interactive = true }) {
  const gltf = useGLTF(MODEL_URL);
  const handleLaneClick = (event) => {
    event.stopPropagation();
    const localX = event.point.x;
    const localZ = event.point.z - lane.z;
    const nearest = MACHINE_LAYOUT.reduce((best, machine) => {
      const distance = Math.hypot(localX - machine.x, localZ - machine.z);
      return !best || distance < best.distance ? { machine, distance } : best;
    }, null);

    if (nearest && nearest.distance < 2.2) {
      const { machine } = nearest;
      onSelect({
        id: `${lane.id}-${machine.type}`,
        lane,
        machine,
        position: [machine.x, 0.35, lane.z + machine.z],
      });
    }
  };

  const model = useMemo(() => {
    const cloned = SkeletonUtils.clone(gltf.scene);
    cloned.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = false;
        child.receiveShadow = true;
        child.frustumCulled = true;
      }
    });
    return cloned;
  }, [gltf.scene]);

  const mixer = useMemo(() => (
    gltf.animations?.length ? new THREE.AnimationMixer(model) : null
  ), [gltf.animations, model]);

  useEffect(() => {
    if (!mixer || !gltf.animations?.length) return undefined;
    gltf.animations.forEach((clip) => mixer.clipAction(clip).play());
    return () => mixer.stopAllAction();
  }, [gltf.animations, mixer]);

  useFrame((_, delta) => {
    mixer?.update(delta);
  });

  return (
    <group position={[0, 0, lane.z]}>
      {/* While placing a new machine, clicks belong to the placement floor, not to machine selection. */}
      <group scale={MODEL_SCALE} rotation={[0, 0, 0]} onClick={interactive ? handleLaneClick : undefined}>
        <primitive object={model} />
      </group>

      <LaneZone lane={lane} />
      <ConveyorMotion z={0.2} />

      {MACHINE_LAYOUT.map((machine) => {
        const id = `${lane.id}-${machine.type}`;
        const selected = selectedId === id;
        return (
          <group key={id} position={[machine.x, 0.04, machine.z]}>
            <mesh
              position={[0, 1.0, 0]}
              onClick={interactive ? (event) => {
                event.stopPropagation();
                onSelect({ id, lane, machine, position: [machine.x, 0.35, lane.z + machine.z] });
              } : undefined}
            >
              <boxGeometry args={[machine.size[0] + 0.25, 2.1, machine.size[1] + 0.25]} />
              <meshBasicMaterial transparent opacity={0.01} depthWrite={false} color="#38bdf8" />
            </mesh>
            {selected && <SelectionOutline size={machine.size} />}
            <MachineBeacon selected={selected} status={statuses?.[id]} />
          </group>
        );
      })}
    </group>
  );
}

function LaneZone({ lane }) {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <planeGeometry args={[10.2, 2.35]} />
        <meshStandardMaterial
          color={lane.tone}
          transparent
          opacity={0.055}
          roughness={0.9}
          metalness={0.1}
        />
      </mesh>
      <Html position={[-5.1, 0.08, -1.12]} transform distanceFactor={9}>
        <div style={{
          padding: '4px 7px',
          borderRadius: 5,
          background: 'rgba(255,255,255,.82)',
          border: '1px solid rgba(226,232,240,.9)',
          color: '#1748C8',
          font: '800 8px JetBrains Mono, monospace',
          letterSpacing: '.12em',
          whiteSpace: 'nowrap',
        }}>
          {lane.label}
        </div>
      </Html>
    </group>
  );
}

function ConveyorMotion({ z }) {
  const mat = useRef();
  useFrame((_, delta) => {
    if (mat.current) mat.current.map?.offset?.add(new THREE.Vector2(delta * 0.7, 0));
  });

  return (
    <group position={[0.95, 0.08, z]}>
      {[-0.55, 0, 0.55].map((offset) => (
        <mesh key={offset} rotation={[-Math.PI / 2, 0, 0]} position={[offset, 0.018, 0]}>
          <planeGeometry args={[0.62, 0.08]} />
          <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={0.32} transparent opacity={0.58} />
        </mesh>
      ))}
    </group>
  );
}

// Beacon colour mirrors the backend machine status; grey when no status is known.
const BEACON_COLORS = { normal: '#22c55e', warning: '#f59e0b', unrated: '#f59e0b', emergency: '#dc2626' };

function MachineBeacon({ selected, status }) {
  const ref = useRef();
  useFrame(({ clock }) => {
    if (ref.current) {
      const scale = 1 + Math.sin(clock.elapsedTime * 3.2) * 0.12;
      ref.current.scale.setScalar(scale);
    }
  });

  return (
      <mesh ref={ref} position={[0.1, 1.05, -0.04]}>
      <sphereGeometry args={[selected ? 0.07 : 0.045, 16, 16]} />
      <meshBasicMaterial color={BEACON_COLORS[status] || '#94a3b8'} transparent opacity={selected ? 0.96 : 0.7} />
    </mesh>
  );
}

function SelectionOutline({ size }) {
  const ring = useRef();
  useFrame(({ clock }) => {
    if (ring.current) {
      ring.current.rotation.z = clock.elapsedTime * 0.4;
      ring.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 2) * 0.025);
    }
  });

  return (
    <group position={[0, 0.08, 0]}>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[Math.max(size[0], size[1]) * 0.58, 0.018, 12, 96]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.9} />
      </mesh>
      <RoundedBox args={[size[0] + 0.2, 0.08, size[1] + 0.2]} radius={0.04} position={[0, 0.04, 0]}>
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.16} depthWrite={false} />
      </RoundedBox>
      <pointLight position={[0, 1.15, 0]} color="#38bdf8" intensity={1.2} distance={3.2} />
    </group>
  );
}

function CameraController({ presetKey, focus }) {
  const controls = useRef();
  const { camera } = useThree();
  const animating = useRef(true);
  const target = useMemo(() => new THREE.Vector3(), []);
  const desiredPosition = useMemo(() => new THREE.Vector3(), []);
  const desiredTarget = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const preset = CAMERA_PRESETS[presetKey] || CAMERA_PRESETS.factory;
    desiredPosition.fromArray(preset.position);
    desiredTarget.fromArray(preset.target);
    animating.current = true;
  }, [presetKey, desiredPosition, desiredTarget]);

  useEffect(() => {
    if (!focus) return;
    const [x, y, z] = focus.position;
    const offset = focus.machine.type === 'conveyor'
      ? [4.8, 2.7, 2.5]
      : focus.machine.type === 'palletize'
      ? [3.4, 2.7, 2.6]
      : [3.6, 2.45, 2.9];
    desiredPosition.set(x + offset[0], y + offset[1], z + offset[2]);
    desiredTarget.set(x, y + 0.5, z);
    animating.current = true;
  }, [focus, desiredPosition, desiredTarget]);

  useFrame(() => {
    if (!animating.current) return;

    camera.position.lerp(desiredPosition, 0.075);
    target.copy(controls.current?.target || desiredTarget).lerp(desiredTarget, 0.095);
    if (controls.current) {
      controls.current.target.copy(target);
      controls.current.update();
    }

    if (
      camera.position.distanceTo(desiredPosition) < 0.035 &&
      (!controls.current || controls.current.target.distanceTo(desiredTarget) < 0.035)
    ) {
      camera.position.copy(desiredPosition);
      if (controls.current) {
        controls.current.target.copy(desiredTarget);
        controls.current.update();
      }
      animating.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controls}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.58}
      zoomSpeed={0.72}
      panSpeed={0.55}
      minDistance={3.3}
      maxDistance={13.5}
      minPolarAngle={0.22}
      maxPolarAngle={Math.PI / 2.32}
      enablePan
      onStart={() => {
        animating.current = false;
      }}
      makeDefault
    />
  );
}

// Floor outline and the floor footprint of every triangle in the factory model, for every production line, in metres.
// Triangles (not whole meshes) are used because many meshes in the model are merged groups whose bounding boxes would
// cover the open floor between machines.
function useFactoryObstacles() {
  const gltf = useGLTF(MODEL_URL);
  return useMemo(() => {
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);
    const s = MODEL_SCALE;
    const modelBox = new THREE.Box3().setFromObject(scene);
    const floors = [
      { minX: -10, maxX: 10, minZ: -9, maxZ: 9 }, // scene floor plane
      ...LANES.map((lane) => ({ // each line's own factory floor
        minX: modelBox.min.x * s, maxX: modelBox.max.x * s,
        minZ: modelBox.min.z * s + lane.z, maxZ: modelBox.max.z * s + lane.z,
      })),
    ];
    const floor = {
      minX: Math.min(...floors.map((f) => f.minX)), maxX: Math.max(...floors.map((f) => f.maxX)),
      minZ: Math.min(...floors.map((f) => f.minZ)), maxZ: Math.max(...floors.map((f) => f.maxZ)),
    };
    const occupancy = buildOccupancy([], { floor, floors });
    const v = new THREE.Vector3();
    const xs = [0, 0, 0];
    const ys = [0, 0, 0];
    const zs = [0, 0, 0];
    scene.traverse((child) => {
      if (!child.isMesh) return;
      const position = child.geometry.attributes.position;
      const index = child.geometry.index;
      const count = index ? index.count : position.count;
      for (let t = 0; t + 2 < count; t += 3) {
        for (let k = 0; k < 3; k += 1) {
          v.fromBufferAttribute(position, index ? index.getX(t + k) : t + k).applyMatrix4(child.matrixWorld);
          xs[k] = v.x * s; ys[k] = v.y * s; zs[k] = v.z * s;
        }
        // Floor slabs and flat floor markings do not block a machine.
        if (Math.max(ys[0], ys[1], ys[2]) < 0.08) continue;
        const minX = Math.min(xs[0], xs[1], xs[2]);
        const maxX = Math.max(xs[0], xs[1], xs[2]);
        const minZ = Math.min(zs[0], zs[1], zs[2]);
        const maxZ = Math.max(zs[0], zs[1], zs[2]);
        for (const lane of LANES) markObstacle(occupancy, minX, maxX, minZ + lane.z, maxZ + lane.z);
      }
    });
    return occupancy;
  }, [gltf.scene]);
}

// Hover to preview a machine anywhere on the floor; click a spot where it fits to place it there.
function PlacementSystem({ active, onStatus }) {
  const machineType = typeof active === 'string' ? active : 'conveyor';
  const footprint = MACHINE_FOOTPRINTS[machineType] || MACHINE_FOOTPRINTS.conveyor;
  const occupancy = useFactoryObstacles();
  const start = useMemo(() => nearestFit(occupancy, 11.5, 1, footprint) || [11.5, 1], [occupancy, footprint]);
  const [state, setState] = useState({ machineType, hover: null, placed: null });
  const current = state.machineType === machineType ? state : { machineType, hover: null, placed: null };
  const snap = (v) => Math.round(v / SNAP) * SNAP;
  const hover = current.hover || current.placed || start;
  const hoverFit = useMemo(() => checkFit(occupancy, hover[0], hover[1], footprint), [occupancy, hover, footprint]);
  const shown = current.placed || hover;
  const shownFit = current.placed ? { ok: true, reason: 'fits' } : hoverFit;

  useEffect(() => {
    if (!active) return;
    onStatus?.({ machineType, reason: hoverFit.reason, hover, placed: current.placed });
  }, [active, machineType, hoverFit.reason, hover[0], hover[1], current.placed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!active) return null;

  return (
    <group>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(occupancy.floor.minX + occupancy.floor.maxX) / 2, 0.02, (occupancy.floor.minZ + occupancy.floor.maxZ) / 2]}
        onPointerMove={(event) => {
          event.stopPropagation();
          const next = [snap(event.point.x), snap(event.point.z)];
          if (next[0] !== hover[0] || next[1] !== hover[1]) setState({ ...current, hover: next });
        }}
        onClick={(event) => {
          event.stopPropagation();
          const spot = [snap(event.point.x), snap(event.point.z)];
          if (checkFit(occupancy, spot[0], spot[1], footprint).ok) setState({ ...current, hover: spot, placed: spot });
        }}
      >
        <planeGeometry args={[occupancy.floor.maxX - occupancy.floor.minX, occupancy.floor.maxZ - occupancy.floor.minZ]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Where a click would place it: green fits, red does not. */}
      {current.placed && (current.hover?.[0] !== current.placed[0] || current.hover?.[1] !== current.placed[1]) && current.hover && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[current.hover[0], 0.05, current.hover[1]]}>
          <planeGeometry args={[footprint.w, footprint.d]} />
          <meshBasicMaterial color={hoverFit.ok ? '#22c55e' : '#ef4444'} transparent opacity={0.3} depthWrite={false} />
        </mesh>
      )}
      <PlacementPreview position={[shown[0], 0.04, shown[1]]} valid={shownFit.ok} machineType={machineType} />
    </group>
  );
}

function PlacementPreview({ position, valid, machineType }) {
  return (
    <group position={position}>
      <MachinePrimitive type={machineType} valid={valid} />
      {!valid && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
          <planeGeometry args={[
            (MACHINE_FOOTPRINTS[machineType] || MACHINE_FOOTPRINTS.conveyor).w,
            (MACHINE_FOOTPRINTS[machineType] || MACHINE_FOOTPRINTS.conveyor).d,
          ]} />
          <meshBasicMaterial color="#ef4444" transparent opacity={0.28} depthWrite={false} />
        </mesh>
      )}
      <pointLight color={valid ? '#22c55e' : '#ef4444'} intensity={valid ? 1.65 : 0.9} distance={4.8} position={[0, 1.4, 0]} />
    </group>
  );
}

function MachinePrimitive({ type, valid }) {
  const tone = valid ? '#22c55e' : '#ef4444';
  const dark = valid ? '#15803d' : '#991b1b';
  const metal = valid ? '#bbf7d0' : '#fecaca';
  const opacity = valid ? 0.96 : 0.38;

  if (type === 'conveyor') {
    return (
      <group>
        <MachineMatBox args={[3.4, 0.2, 0.85]} position={[0, 0.28, 0]} color={tone} opacity={opacity} />
        {[-1.35, -0.45, 0.45, 1.35].map((x) => (
          <MachineMatBox key={x} args={[0.14, 0.48, 0.14]} position={[x, 0.05, -0.45]} color={dark} opacity={opacity} />
        ))}
        {[[-1.25, 0.62], [0, 0.62], [1.25, 0.62]].map(([x, y]) => (
          <MachineMatBox key={x} args={[0.5, 0.16, 0.56]} position={[x, y, 0]} color={metal} opacity={opacity} />
        ))}
      </group>
    );
  }

  if (type === 'palletize') {
    return (
      <group>
        <MachineMatBox args={[1.1, 0.28, 0.95]} position={[0, 0.18, 0]} color={dark} opacity={opacity} />
        <MachineMatBox args={[0.34, 1.2, 0.34]} position={[0, 0.9, 0]} color={tone} opacity={opacity} />
        <group position={[0, 1.55, 0]} rotation={[0, 0, -0.62]}>
          <MachineMatBox args={[0.28, 1.35, 0.28]} position={[0, 0.55, 0]} color={tone} opacity={opacity} />
        </group>
        <MachineMatBox args={[0.7, 0.16, 0.22]} position={[0.72, 2.1, 0]} color={metal} opacity={opacity} />
        <MachineMatBox args={[0.9, 0.36, 0.9]} position={[1.0, 0.24, 0.92]} color={metal} opacity={opacity} />
      </group>
    );
  }

  if (type === 'milling') {
    return (
      <group>
        <MachineMatBox args={[2.05, 0.34, 1.25]} position={[0, 0.22, 0]} color={dark} opacity={opacity} />
        <MachineMatBox args={[1.55, 1.1, 1.15]} position={[0.05, 0.92, 0]} color={tone} opacity={opacity} />
        <MachineMatBox args={[0.82, 0.28, 0.92]} position={[-0.58, 1.6, 0]} color={metal} opacity={opacity} />
        <MachineMatBox args={[0.42, 0.42, 0.42]} position={[0.8, 1.35, -0.45]} color={metal} opacity={opacity} />
      </group>
    );
  }

  return (
    <group>
      <MachineMatBox args={[1.45, 0.3, 1.1]} position={[0, 0.2, 0]} color={dark} opacity={opacity} />
      <MachineMatBox args={[0.78, 1.2, 0.72]} position={[0, 0.98, 0]} color={tone} opacity={opacity} />
      <mesh position={[0, 1.78, 0]} rotation={[0, Math.PI / 4, 0]}>
        <coneGeometry args={[0.58, 0.72, 4]} />
        <meshStandardMaterial color={metal} emissive={valid ? '#16a34a' : '#dc2626'} emissiveIntensity={valid ? 0.25 : 0.12} transparent opacity={opacity} roughness={0.42} />
      </mesh>
    </group>
  );
}

function MachineMatBox({ args, position, color, opacity }) {
  return (
    <RoundedBox args={args} position={position} radius={0.05}>
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.16}
        transparent
        opacity={opacity}
        roughness={0.5}
        metalness={0.12}
      />
    </RoundedBox>
  );
}

function FactoryLighting() {
  return (
    <>
      <ambientLight intensity={0.72} />
      <directionalLight
        position={[4.8, 8.2, 5.5]}
        intensity={2.25}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={9}
        shadow-camera-bottom={-9}
      />
      <spotLight position={[-5.5, 5.8, -6.2]} angle={0.42} penumbra={0.65} intensity={0.95} color="#dbeafe" />
      <spotLight position={[5.5, 5.2, 6.2]} angle={0.42} penumbra={0.65} intensity={0.9} color="#ccfbf1" />
      <Environment preset="city" />
    </>
  );
}

function FactoryWorld({ activePreset, selected, setSelected, showNewMachine, onSelectMachine, statuses, onPlacementStatus }) {
  const activeSelection = showNewMachine ? null : selected;
  return (
    <>
      <color attach="background" args={['#eef4fb']} />
      <fog attach="fog" args={['#eef4fb', 12, 24]} />
      <FactoryLighting />

      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.015, 0]}>
        <planeGeometry args={[20, 18]} />
        <meshStandardMaterial color="#d7e0ea" roughness={0.82} metalness={0.06} />
      </mesh>
      <Grid
        position={[0, 0.002, 0]}
        args={[20, 18]}
        cellSize={0.5}
        cellThickness={0.45}
        cellColor="#9aa5b4"
        sectionSize={2}
        sectionThickness={0.85}
        sectionColor="#64748b"
        fadeDistance={18}
        fadeStrength={1.2}
      />

      <ContactShadows position={[0, 0.02, 0]} opacity={0.22} scale={12} blur={2.1} far={4.2} resolution={512} />

      {LANES.map((lane) => (
        <ProductionLane
          key={lane.id}
          lane={lane}
          interactive={!showNewMachine}
          selectedId={activeSelection?.id}
          statuses={statuses}
          onSelect={(selection) => {
            setSelected(selection);
            if (selection?.id && onSelectMachine) onSelectMachine(selection.id);
          }}
        />
      ))}

      <PlacementSystem active={showNewMachine} onStatus={onPlacementStatus} />
      <CameraController presetKey={activePreset} focus={activeSelection} />
    </>
  );
}

function getMachineLabel(type) {
  return MACHINE_LAYOUT.find((machine) => machine.type === type)?.label || 'Machine';
}

function LoadingFallback() {
  return (
    <Html center>
      <div style={{
        padding: '9px 12px',
        borderRadius: 8,
        background: 'rgba(255,255,255,.88)',
        border: '1px solid rgba(226,232,240,.9)',
        color: '#1748C8',
        font: '800 10px JetBrains Mono, monospace',
        letterSpacing: '.12em',
        textTransform: 'uppercase',
      }}>
        Loading factory twin
      </div>
    </Html>
  );
}

export default function FactoryScene({ mId = 'overall', showNewMachine = false, onSelectMachine, statuses }) {
  const [activePreset, setActivePreset] = useState('factory');
  const [selected, setSelected] = useState(null);
  const [placement, setPlacement] = useState(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (showNewMachine) {
        setActivePreset('factory');
        setSelected(null);
        return;
      }

      if (mId?.startsWith('line1')) setActivePreset('line1');
      else if (mId?.startsWith('line2')) setActivePreset('line2');
      else if (mId?.startsWith('line3')) setActivePreset('line3');
      else setActivePreset('factory');

      const match = mId?.match(/^(line\d+)-(.+)$/);
      if (match) {
        const lane = LANES.find((item) => item.id === match[1]);
        const machine = MACHINE_LAYOUT.find((item) => item.type === match[2]);
        if (lane && machine) {
          setSelected({
            id: mId,
            lane,
            machine,
            position: [machine.x, 0.35, lane.z + machine.z],
          });
          return;
        }
      }

      setSelected(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [mId, showNewMachine]);

  return (
    <Shell>
      <Canvas
        shadows
        dpr={[1, 1.25]}
        camera={{ position: CAMERA_PRESETS.factory.position, fov: 42, near: 0.1, far: 120 }}
        gl={{ antialias: false, powerPreference: 'high-performance' }}
      >
        <Suspense fallback={<LoadingFallback />}>
          <FactoryWorld
            activePreset={activePreset}
            selected={selected}
            setSelected={setSelected}
            showNewMachine={showNewMachine}
            onSelectMachine={onSelectMachine}
            statuses={statuses}
            onPlacementStatus={setPlacement}
          />
        </Suspense>
      </Canvas>

      {showNewMachine && (
        <>
          <PlacementLegend>
            <PlacementLegendTitle>{getMachineLabel(showNewMachine)} Placement</PlacementLegendTitle>
            <PlacementLegendBody>
              Move over the floor: green means the whole footprint fits with {CLEARANCE_LABEL} clearance from existing
              equipment, red means it overlaps equipment or leaves the floor. Click a green spot to place it.
            </PlacementLegendBody>
            {placement?.machineType === showNewMachine && (
              <PlacementLegendBody style={{ color: placement.placed ? '#15803d' : placement.reason === 'fits' ? '#15803d' : '#b91c1c', fontWeight: 700 }}>
                {placement.placed
                  ? `Placed at x ${placement.placed[0].toFixed(2)} m, z ${placement.placed[1].toFixed(2)} m. Click elsewhere to move it.`
                  : placement.reason === 'fits' ? 'Fits here: click to place.'
                    : placement.reason === 'outside' ? 'Outside the factory floor.' : 'Overlaps existing equipment.'}
              </PlacementLegendBody>
            )}
          </PlacementLegend>
          <PlacementModePill>{placement?.placed ? 'Placed · single machine (simulation)' : 'Placement preview · single machine (simulation)'}</PlacementModePill>
        </>
      )}

    </Shell>
  );
}

useGLTF.preload(MODEL_URL);
