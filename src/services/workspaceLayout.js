// Workspace layout model: which panes a route shows, their sizes, and persistence.
// Panes: twin (digital twin), content (the page), inspector (selected-asset details).

export const MODES = {
  twin: { label: 'Twin only', panes: ['twin'] },
  split: { label: 'Twin + page', panes: ['twin', 'content'] },
  monitor: { label: 'Twin + page + inspector', panes: ['twin', 'content', 'inspector'] },
  focus: { label: 'Page only', panes: ['content'] },
};

// Per route: allowed modes (first is the default). The bearing page never shows the factory twin:
// it is a laboratory test-rig asset, not a factory machine.
export const ROUTE_LAYOUTS = {
  dashboard: ['monitor', 'split', 'focus', 'twin'],
  'ai-prediction': ['split', 'monitor', 'focus', 'twin'],
  'ai-advisor': ['split', 'focus', 'monitor', 'twin'],
  maintenance: ['focus', 'split', 'monitor'],
  bearing: ['focus'],
};

export const DEFAULT_SIZES = { twin: 0.4, inspector: 0.24 };
export const LIMITS = { twin: [0.22, 0.72], inspector: [0.16, 0.4] };
export const STORAGE_KEY = 'surprice.workspace.v1';

export function clamp(value, [low, high]) {
  if (!Number.isFinite(value)) return low;
  return Math.min(high, Math.max(low, value));
}

export function allowedModes(route) {
  return ROUTE_LAYOUTS[route] || ['focus'];
}

export function resolveLayout(route, saved = {}) {
  const allowed = allowedModes(route);
  const entry = saved[route] || {};
  const mode = allowed.includes(entry.mode) ? entry.mode : allowed[0];
  const previous = allowed.includes(entry.previous) ? entry.previous : null;
  return {
    mode,
    previous,
    twin: clamp(entry.twin ?? DEFAULT_SIZES.twin, LIMITS.twin),
    inspector: clamp(entry.inspector ?? DEFAULT_SIZES.inspector, LIMITS.inspector),
  };
}

export function visiblePanes(mode) {
  const panes = (MODES[mode] || MODES.focus).panes;
  return { twin: panes.includes('twin'), content: panes.includes('content'), inspector: panes.includes('inspector') };
}

// Below this workspace width a three-panel layout leaves each pane too narrow to read.
export const MIN_THREE_PANEL_WIDTH = 1000;

// Drop the inspector (not the saved preference) when the workspace is too narrow for three panes.
export function fitPanes(panes, width) {
  if (width && width < MIN_THREE_PANEL_WIDTH && panes.twin && panes.content && panes.inspector) {
    return { ...panes, inspector: false, fitted: true };
  }
  return { ...panes, fitted: false };
}

// Expand the page to full width, remembering where to return.
export function expand(layout, route) {
  if (layout.mode === 'focus' || !allowedModes(route).includes('focus')) return layout;
  return { ...layout, mode: 'focus', previous: layout.mode };
}

export function restore(layout, route) {
  const allowed = allowedModes(route);
  const target = layout.previous && allowed.includes(layout.previous) ? layout.previous : allowed[0];
  return { ...layout, mode: target, previous: null };
}

export function setMode(layout, route, mode) {
  if (!allowedModes(route).includes(mode)) return layout;
  return { ...layout, mode, previous: null };
}

// Close one pane and fall back to the closest allowed mode without it.
export function closePane(layout, route, pane) {
  const remaining = (MODES[layout.mode]?.panes || []).filter((p) => p !== pane);
  const allowed = allowedModes(route);
  const match = allowed.find((mode) => {
    const panes = MODES[mode].panes;
    return panes.length === remaining.length && panes.every((p) => remaining.includes(p));
  });
  return match ? { ...layout, mode: match, previous: null } : layout;
}

export function resize(layout, pane, fraction) {
  if (!(pane in LIMITS)) return layout;
  return { ...layout, [pane]: clamp(fraction, LIMITS[pane]) };
}

export function loadSaved(storage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function persist(storage, saved, route, layout) {
  const next = { ...saved, [route]: { mode: layout.mode, previous: layout.previous, twin: layout.twin, inspector: layout.inspector } };
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage may be unavailable (private mode); layout still works for this session.
  }
  return next;
}
