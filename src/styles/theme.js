// SurpRice design tokens. "Harvest teal" brand on a cool, light industrial canvas.
// Status colours are reserved for operational state; line hues identify production lines.

export const T = {
  // Surfaces
  bg: '#EDF0F4',          // application canvas
  surface: '#FFFFFF',     // panels
  surfaceAlt: '#F6F8FA',  // panel headers, table headers, inset areas
  surfaceSunk: '#E6EAF0', // wells, inactive segmented controls
  // Ink
  text: '#132033',
  sub: '#45536A',
  muted: '#5F6B7F',
  // Lines
  border: '#DCE1E8',
  borderStrong: '#C3CBD6',
  // Brand
  accent: '#0B6E79',      // primary actions, selection
  accentM: '#12909D',
  accentL: '#E2F2F3',
  accentInk: '#08525A',
  // Status
  success: '#17784B',
  successL: '#E4F4EC',
  warning: '#9A5B00',
  warningL: '#FCF1DE',
  danger: '#C2323A',
  dangerL: '#FBE7E8',
  info: '#2B66C8',
  infoL: '#E6EEFB',
  offline: '#8691A3',
  // Legacy aliases (older components)
  glass: '#FFFFFF',
  glassBorder: '#DCE1E8',
};

// Production line identity colours (not status).
export const LINE_COLORS = {
  line1: '#2F6BD3',
  line2: '#6B4FCB',
  line3: '#BE4B86',
};

// Data provenance identity colours.
export const SOURCE_COLORS = {
  synthetic: { fg: '#5A4FB8', bg: '#EEEBFA', label: 'Synthetic demo data' },
  benchmark: { fg: '#4B5A71', bg: '#E9EDF2', label: 'NASA simulated benchmark' },
  measured: { fg: '#0B6E79', bg: '#E2F2F3', label: 'Real measured lab data' },
  live: { fg: '#17784B', bg: '#E4F4EC', label: 'Live sensor telemetry' },
  scenario: { fg: '#8A5A12', bg: '#FBF1DF', label: 'Scripted scenario' },
};

// Chart series palette (distinct from status colours where possible).
export const SERIES = ['#2F6BD3', '#0B9AA6', '#6B4FCB', '#D07A1E', '#BE4B86'];

export const FONT = {
  sans: "'IBM Plex Sans', 'Segoe UI', system-ui, sans-serif",
  mono: "'IBM Plex Mono', 'Cascadia Mono', Consolas, monospace",
};

export const RADIUS = { sm: '4px', md: '6px', lg: '8px' };

export const CAM_START = { x: 900, y: 600, z: 900 };
export const CAM_END   = { x: 450, y: 280, z: 450 };

export const STATUS_CONFIG = {
  normal:    { label: 'Normal',         color: T.success, bg: T.successL, border: 'rgba(29,138,87,0.28)' },
  warning:   { label: 'Warning',        color: T.warning, bg: T.warningL, border: 'rgba(184,110,5,0.3)' },
  emergency: { label: 'Critical',       color: T.danger,  bg: T.dangerL,  border: 'rgba(194,50,58,0.3)' },
  offline:   { label: 'Offline',        color: T.offline, bg: '#EEF0F3',  border: 'rgba(134,145,163,0.35)' },
  unrated:   { label: 'Unit review',    color: T.warning, bg: T.warningL, border: 'rgba(184,110,5,0.3)' },
  pending:   { label: 'No prediction',  color: T.offline, bg: '#EEF0F3',  border: 'rgba(134,145,163,0.35)' },
};

export const STATUSES = ['normal', 'warning', 'emergency', 'offline'];
