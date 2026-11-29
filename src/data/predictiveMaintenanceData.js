export const MODEL_READINESS = {
  model: 'Gradient Boosted RUL Regressor',
  dataset: 'Static visual demo data, not model evaluation',
  rulUnit: 'hours',
  rulBasis: 'mock_demo',
  validation: {
    mae: null,
    rmse: null,
    r2: null,
    unit: null,
  },
  noiseHandling: [
    'Rolling median smoothing for vibration spikes',
    'Forward-fill + interpolation for missing sensor windows',
    'Robust z-score filtering before feature extraction',
  ],
  features: [
    '7-point vibration slope',
    'Temperature moving average',
    'Load variance',
    'Energy draw delta',
    'Recent anomaly count',
  ],
};

export const PREDICTIVE_STATE = {
  overall: {
    rulHours: 132,
    changePoint: '09:27',
    state: 'Degrading',
    confidence: 84,
    reason: 'Vibration variance rose 42% while load stayed high for 18 minutes.',
    topFactors: [
      { label: 'Vibration slope', impact: 42 },
      { label: 'Thermal drift', impact: 26 },
      { label: 'Load variance', impact: 19 },
    ],
  },
  line1: {
    rulHours: 268,
    changePoint: 'None',
    state: 'Healthy',
    confidence: 91,
    reason: 'Stable vibration and temperature profile across the last operating window.',
    topFactors: [
      { label: 'Low vibration', impact: 36 },
      { label: 'Stable load', impact: 31 },
      { label: 'Normal temperature', impact: 24 },
    ],
  },
  line2: {
    rulHours: 188,
    changePoint: '09:41',
    state: 'Watch',
    confidence: 82,
    reason: 'Short load spike detected; no sustained thermal drift yet.',
    topFactors: [
      { label: 'Load spike', impact: 38 },
      { label: 'Energy delta', impact: 22 },
      { label: 'Recent anomaly', impact: 18 },
    ],
  },
  line3: {
    rulHours: 74,
    changePoint: '09:27',
    state: 'Impaired',
    confidence: 88,
    reason: 'Palletizer vibration crossed the warning band and stayed elevated.',
    topFactors: [
      { label: 'Vibration slope', impact: 48 },
      { label: 'Anomaly count', impact: 27 },
      { label: 'Temperature drift', impact: 16 },
    ],
  },
};

const MACHINE_PREDICTIVE_STATE = {
  'line1-husker': {
    rulHours: 292,
    changePoint: 'None',
    state: 'Healthy',
    confidence: 92,
    reason: 'Paddy husker roller vibration is steady and feed load remains balanced.',
    topFactors: [
      { label: 'Roller vibration', impact: 34 },
      { label: 'Feed load', impact: 29 },
      { label: 'Temperature stability', impact: 21 },
    ],
  },
  'line1-milling': {
    rulHours: 318,
    changePoint: 'None',
    state: 'Healthy',
    confidence: 93,
    reason: 'Rice milling unit shows low blade vibration and stable grain temperature.',
    topFactors: [
      { label: 'Blade vibration', impact: 36 },
      { label: 'Grain temperature', impact: 26 },
      { label: 'Motor current', impact: 20 },
    ],
  },
  'line1-conveyor': {
    rulHours: 286,
    changePoint: 'None',
    state: 'Healthy',
    confidence: 90,
    reason: 'Conveyor belt tracking and motor vibration remain within the normal band.',
    topFactors: [
      { label: 'Belt tracking', impact: 33 },
      { label: 'Motor vibration', impact: 27 },
      { label: 'Load variance', impact: 19 },
    ],
  },
  'line1-palletize': {
    rulHours: 244,
    changePoint: 'None',
    state: 'Healthy',
    confidence: 89,
    reason: 'Palletizing robot arm cycles are consistent with no thermal drift.',
    topFactors: [
      { label: 'Arm cycle time', impact: 35 },
      { label: 'Joint temperature', impact: 24 },
      { label: 'Grip retries', impact: 18 },
    ],
  },
  'line2-husker': {
    rulHours: 238,
    changePoint: 'None',
    state: 'Healthy',
    confidence: 88,
    reason: 'Husker load is slightly higher than Line 1 but remains stable.',
    topFactors: [
      { label: 'Feed load', impact: 34 },
      { label: 'Roller pressure', impact: 27 },
      { label: 'Temperature', impact: 20 },
    ],
  },
  'line2-milling': {
    rulHours: 252,
    changePoint: 'None',
    state: 'Healthy',
    confidence: 89,
    reason: 'Milling unit has stable vibration with no sustained heat increase.',
    topFactors: [
      { label: 'Blade vibration', impact: 35 },
      { label: 'Motor current', impact: 25 },
      { label: 'Thermal drift', impact: 19 },
    ],
  },
  'line2-conveyor': {
    rulHours: 188,
    changePoint: '09:41',
    state: 'Watch',
    confidence: 82,
    reason: 'Short conveyor load spike detected; no sustained thermal drift yet.',
    topFactors: [
      { label: 'Load spike', impact: 38 },
      { label: 'Belt vibration', impact: 24 },
      { label: 'Energy delta', impact: 18 },
    ],
  },
  'line2-palletize': {
    rulHours: 276,
    changePoint: 'None',
    state: 'Healthy',
    confidence: 91,
    reason: 'Palletizing robot arm temperature and cycle time are stable.',
    topFactors: [
      { label: 'Joint temperature', impact: 31 },
      { label: 'Cycle time', impact: 27 },
      { label: 'Grip retries', impact: 17 },
    ],
  },
  'line3-husker': {
    rulHours: 232,
    changePoint: 'None',
    state: 'Healthy',
    confidence: 87,
    reason: 'Paddy husker remains normal; line risk is coming from the packing end.',
    topFactors: [
      { label: 'Roller vibration', impact: 32 },
      { label: 'Feed load', impact: 25 },
      { label: 'Temperature', impact: 18 },
    ],
  },
  'line3-milling': {
    rulHours: 246,
    changePoint: 'None',
    state: 'Healthy',
    confidence: 88,
    reason: 'Rice milling unit is not the current line bottleneck.',
    topFactors: [
      { label: 'Blade vibration', impact: 33 },
      { label: 'Grain temperature', impact: 24 },
      { label: 'Load variance', impact: 18 },
    ],
  },
  'line3-conveyor': {
    rulHours: 214,
    changePoint: '09:34',
    state: 'Watch',
    confidence: 84,
    reason: 'Conveyor load varies near the palletizer handoff but remains below alert level.',
    topFactors: [
      { label: 'Handoff load', impact: 36 },
      { label: 'Belt vibration', impact: 24 },
      { label: 'Speed variance', impact: 18 },
    ],
  },
  'line3-palletize': {
    rulHours: 74,
    changePoint: '09:27',
    state: 'Impaired',
    confidence: 88,
    reason: 'Palletizing robot motor temperature and arm vibration crossed the warning band.',
    topFactors: [
      { label: 'Arm vibration', impact: 48 },
      { label: 'Motor temperature', impact: 27 },
      { label: 'Grip retries', impact: 16 },
    ],
  },
};

export function getPredictiveState(mId) {
  let prediction;
  if (!mId || mId === 'overall') prediction = PREDICTIVE_STATE.overall;
  else if (MACHINE_PREDICTIVE_STATE[mId]) prediction = MACHINE_PREDICTIVE_STATE[mId];
  else if (mId.startsWith('line1')) prediction = PREDICTIVE_STATE.line1;
  else if (mId.startsWith('line2')) prediction = PREDICTIVE_STATE.line2;
  else if (mId.startsWith('line3')) prediction = PREDICTIVE_STATE.line3;
  else prediction = PREDICTIVE_STATE.overall;
  return { ...prediction, rulValue: prediction.rulHours, rulUnit: 'hours', rulBasis: 'mock_demo' };
}
