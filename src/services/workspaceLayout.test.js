import assert from 'node:assert/strict';
import test from 'node:test';

import {
  allowedModes, closePane, expand, fitPanes, loadSaved, persist, resize, resolveLayout, restore, setMode, STORAGE_KEY, visiblePanes,
} from './workspaceLayout.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, data };
}

test('routes get sensible defaults and the bearing page never shows the factory twin', () => {
  assert.equal(resolveLayout('dashboard').mode, 'monitor');
  assert.equal(resolveLayout('maintenance').mode, 'focus');
  assert.deepEqual(allowedModes('bearing'), ['focus']);
  assert.equal(resolveLayout('bearing', { bearing: { mode: 'split' } }).mode, 'focus');
  assert.equal(resolveLayout('unknown-route').mode, 'focus');
});

test('visible panes follow the mode', () => {
  assert.deepEqual(visiblePanes('monitor'), { twin: true, content: true, inspector: true });
  assert.deepEqual(visiblePanes('split'), { twin: true, content: true, inspector: false });
  assert.deepEqual(visiblePanes('focus'), { twin: false, content: true, inspector: false });
  assert.deepEqual(visiblePanes('twin'), { twin: true, content: false, inspector: false });
});

test('expand and restore return to the previous arrangement', () => {
  const start = resolveLayout('dashboard');
  const expanded = expand(start, 'dashboard');
  assert.equal(expanded.mode, 'focus');
  assert.equal(restore(expanded, 'dashboard').mode, 'monitor');
  assert.equal(expand(resolveLayout('bearing'), 'bearing').mode, 'focus');
  assert.equal(restore({ mode: 'focus', previous: null }, 'maintenance').mode, 'focus');
});

test('closing a pane falls back to an allowed arrangement', () => {
  const monitor = resolveLayout('dashboard');
  assert.equal(closePane(monitor, 'dashboard', 'inspector').mode, 'split');
  assert.equal(closePane(monitor, 'dashboard', 'twin').mode, 'monitor'); // no allowed content+inspector mode
  assert.equal(closePane(setMode(monitor, 'dashboard', 'split'), 'dashboard', 'twin').mode, 'focus');
  assert.equal(setMode(monitor, 'bearing', 'twin').mode, 'monitor'); // disallowed mode ignored
});

test('sizes are clamped and invalid values never break the layout', () => {
  const layout = resolveLayout('dashboard');
  assert.equal(resize(layout, 'twin', 0.95).twin, 0.72);
  assert.equal(resize(layout, 'twin', 0.01).twin, 0.22);
  assert.equal(resize(layout, 'inspector', Number.NaN).inspector, 0.16);
  assert.equal(resize(layout, 'content', 0.5), layout);
  assert.equal(resolveLayout('dashboard', { dashboard: { twin: 9 } }).twin, 0.72);
});

test('layout preferences persist per route and survive corrupt storage', () => {
  const storage = memoryStorage();
  const saved = persist(storage, {}, 'dashboard', { ...resolveLayout('dashboard'), mode: 'split', twin: 0.5 });
  assert.equal(resolveLayout('dashboard', loadSaved(storage)).twin, 0.5);
  assert.equal(resolveLayout('dashboard', saved).mode, 'split');
  assert.deepEqual(loadSaved(memoryStorage({ [STORAGE_KEY]: '{not json' })), {});
  assert.deepEqual(loadSaved(null), {});
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.deepEqual(loadSaved(throwing), {});
  assert.doesNotThrow(() => persist(throwing, {}, 'dashboard', resolveLayout('dashboard')));
});

test('fitPanes hides the inspector only when three panes do not fit', () => {
  const three = visiblePanes('monitor');
  assert.equal(fitPanes(three, 900).inspector, false);
  assert.equal(fitPanes(three, 900).fitted, true);
  assert.equal(fitPanes(three, 1300).inspector, true);
  assert.equal(fitPanes(three, 0).inspector, true);
  assert.equal(fitPanes(visiblePanes('split'), 600).fitted, false);
});
