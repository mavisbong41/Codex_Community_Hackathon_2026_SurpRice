// Free-floor placement for the what-if machine preview. Obstacles are the footprints of everything actually in
// the 3D factory (computed from the model's triangles), rasterised onto a fine grid; a machine fits wherever its whole
// footprint lies on the factory floor and covers no occupied cell. Any machine type may go anywhere that fits.

export const FLOOR = { minX: -10, maxX: 10, minZ: -9, maxZ: 9 };
export const CELL = 0.25; // metres per grid cell
export const CLEARANCE = 0.2; // free margin kept around existing equipment
export const EDGE_MARGIN = 0.2; // keep machines off the very edge of the floor

const FREE = 0;
const BLOCKED = 1;
const OFF_FLOOR = 2;

// floor: bounding rectangle of the grid. floors (optional): the rectangles that are actually floor; cells outside all
// of them count as off the floor. rects: [{ minX, maxX, minZ, maxZ }] obstacles in floor coordinates (metres).
export function buildOccupancy(rects = [], { floor = FLOOR, floors = null, cell = CELL, clearance = CLEARANCE } = {}) {
  const cols = Math.ceil((floor.maxX - floor.minX) / cell);
  const rows = Math.ceil((floor.maxZ - floor.minZ) / cell);
  const grid = new Uint8Array(cols * rows);
  if (floors) {
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        const x = floor.minX + (i + 0.5) * cell;
        const z = floor.minZ + (j + 0.5) * cell;
        if (!floors.some((f) => x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ)) grid[j * cols + i] = OFF_FLOOR;
      }
    }
  }
  const occupancy = { grid, cols, rows, floor, cell, clearance };
  for (const r of rects) markObstacle(occupancy, r.minX, r.maxX, r.minZ, r.maxZ);
  return occupancy;
}

// Marks one obstacle footprint, grown by the clearance, as blocked.
export function markObstacle(occupancy, minX, maxX, minZ, maxZ) {
  const { grid, cols, rows, floor, cell, clearance } = occupancy;
  const c0 = Math.max(0, Math.floor((minX - clearance - floor.minX) / cell));
  const c1 = Math.min(cols - 1, Math.floor((maxX + clearance - floor.minX) / cell));
  const r0 = Math.max(0, Math.floor((minZ - clearance - floor.minZ) / cell));
  const r1 = Math.min(rows - 1, Math.floor((maxZ + clearance - floor.minZ) / cell));
  for (let j = r0; j <= r1; j += 1) {
    for (let i = c0; i <= c1; i += 1) {
      if (grid[j * cols + i] === FREE) grid[j * cols + i] = BLOCKED;
    }
  }
}

// Returns { ok, reason } where reason is 'fits', 'outside' (not fully on the floor) or 'blocked' (overlaps equipment).
export function checkFit(occupancy, x, z, footprint) {
  const { grid, cols, floor, cell } = occupancy;
  const half = { w: footprint.w / 2, d: footprint.d / 2 };
  if (x - half.w < floor.minX + EDGE_MARGIN || x + half.w > floor.maxX - EDGE_MARGIN
    || z - half.d < floor.minZ + EDGE_MARGIN || z + half.d > floor.maxZ - EDGE_MARGIN) {
    return { ok: false, reason: 'outside' };
  }
  // Cells the footprint touches (a tiny epsilon keeps an exact edge from claiming the next cell).
  const eps = 1e-6;
  const c0 = Math.floor((x - half.w - floor.minX) / cell);
  const c1 = Math.floor((x + half.w - floor.minX - eps) / cell);
  const r0 = Math.floor((z - half.d - floor.minZ) / cell);
  const r1 = Math.floor((z + half.d - floor.minZ - eps) / cell);
  let blocked = false;
  for (let j = r0; j <= r1; j += 1) {
    for (let i = c0; i <= c1; i += 1) {
      const v = grid[j * cols + i];
      if (v === OFF_FLOOR) return { ok: false, reason: 'outside' };
      if (v === BLOCKED) blocked = true;
    }
  }
  return blocked ? { ok: false, reason: 'blocked' } : { ok: true, reason: 'fits' };
}

// Nearest position (searching outward on the grid) where the footprint fits, or null. Used to start the preview
// somewhere valid instead of on top of existing equipment.
export function nearestFit(occupancy, x, z, footprint, maxRadius = 12) {
  const { cell } = occupancy;
  if (checkFit(occupancy, x, z, footprint).ok) return [x, z];
  // Search outward ring by ring; keep the straight-line-nearest fit, and stop once no closer one is possible.
  let best = null;
  for (let ring = 1; ring * cell <= maxRadius; ring += 1) {
    if (best && best.distance <= ring * cell) break;
    for (let dj = -ring; dj <= ring; dj += 1) {
      for (let di = -ring; di <= ring; di += 1) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
        const px = x + di * cell;
        const pz = z + dj * cell;
        const distance = Math.hypot(di, dj) * cell;
        if ((!best || distance < best.distance) && checkFit(occupancy, px, pz, footprint).ok) best = { point: [px, pz], distance };
      }
    }
  }
  return best ? best.point : null;
}
