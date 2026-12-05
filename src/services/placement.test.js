import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOccupancy, checkFit, nearestFit } from './placement.js';

const floor = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
const occupancy = buildOccupancy([{ minX: 4, maxX: 6, minZ: 4, maxZ: 6 }], { floor, cell: 0.25, clearance: 0.2 });
const husker = { w: 1.7, d: 1.55 };
const palletizer = { w: 2.8, d: 2.3 };

test('any machine fits on free floor, not just in fixed bays', () => {
  assert.deepEqual(checkFit(occupancy, 2, 2, husker), { ok: true, reason: 'fits' });
  assert.deepEqual(checkFit(occupancy, 8, 8, palletizer), { ok: true, reason: 'fits' });
  assert.equal(checkFit(occupancy, 2, 8, { w: 3.4, d: 1.05 }).ok, true);
});

test('overlapping equipment or its clearance is blocked', () => {
  assert.equal(checkFit(occupancy, 5, 5, husker).reason, 'blocked');
  // Footprint edge 0.1 m from the obstacle: inside the 0.2 m clearance.
  assert.equal(checkFit(occupancy, 4 - 0.1 - husker.w / 2, 5, husker).reason, 'blocked');
  // 0.5 m away: free.
  assert.equal(checkFit(occupancy, 4 - 0.5 - husker.w / 2, 5, husker).ok, true);
});

test('footprints hanging off the floor are rejected', () => {
  assert.equal(checkFit(occupancy, 0.5, 5, husker).reason, 'outside');
  assert.equal(checkFit(occupancy, 5, 9.6, palletizer).reason, 'outside');
});

test('cells outside every floor rectangle count as off the floor', () => {
  // L-shaped floor: the top-right quarter of the 10 x 10 grid is not floor.
  const lShape = buildOccupancy([], {
    floor,
    floors: [{ minX: 0, maxX: 10, minZ: 0, maxZ: 5 }, { minX: 0, maxX: 5, minZ: 5, maxZ: 10 }],
  });
  assert.equal(checkFit(lShape, 2.5, 7.5, husker).ok, true);
  assert.equal(checkFit(lShape, 7.5, 7.5, husker).reason, 'outside');
  assert.equal(checkFit(lShape, 7.5, 2.5, husker).ok, true);
});

test('nearestFit moves a blocked start to the closest free spot', () => {
  const spot = nearestFit(occupancy, 5, 5, husker);
  assert.ok(spot);
  assert.equal(checkFit(occupancy, spot[0], spot[1], husker).ok, true);
  assert.ok(Math.hypot(spot[0] - 5, spot[1] - 5) < 3);
});
