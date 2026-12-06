import { PLAYER_RADIUS, TILE_SIZE } from '../config';
import type { DoorDef, MapDef, RoomDef, StepSurface } from '../content/maps/types';

export type NavGrid = {
  cols: number;
  rows: number;
  /** True if tile is architectural floor (room or corridor). */
  floor: Uint8Array;
  /** True if tile is walkable when no dynamic doors are closed (floor && !solidProp). */
  walkableBase: Uint8Array;
  /** Index into map.rooms, or -1 if corridor / void. */
  roomIdx: Int16Array;
  /**
   * Index into map.doors for every tile covered by a blast door, or -1.
   * Lets door checks run in O(1) per tile instead of scanning every door.
   * Optional so hand-built grids (tests, tools) keep working.
   */
  doorIdx?: Int16Array;
};

export function insideChamferedRoom(r: RoomDef, col: number, row: number): boolean {
  if (col < r.col || col >= r.col + r.w || row < r.row || row >= r.row + r.h) return false;
  const ch = r.chamfer ?? 0;
  if (ch <= 0) return true;
  const lx = col - r.col;
  const rx = r.col + r.w - 1 - col;
  const ty = row - r.row;
  const by = r.row + r.h - 1 - row;
  if (lx + ty < ch) return false;
  if (rx + ty < ch) return false;
  if (lx + by < ch) return false;
  if (rx + by < ch) return false;
  return true;
}

export function buildNavGrid(map: MapDef): NavGrid {
  const total = map.cols * map.rows;
  const floor = new Uint8Array(total);
  const walkableBase = new Uint8Array(total);
  const roomIdx = new Int16Array(total).fill(-1);
  const doorIdx = new Int16Array(total).fill(-1);

  map.rooms.forEach((rm, idx) => {
    for (let r = rm.row; r < rm.row + rm.h; r++) {
      for (let c = rm.col; c < rm.col + rm.w; c++) {
        if (c <= 0 || r <= 0 || c >= map.cols - 1 || r >= map.rows - 1) continue;
        if (insideChamferedRoom(rm, c, r)) {
          const i = r * map.cols + c;
          floor[i] = 1;
          walkableBase[i] = 1;
          roomIdx[i] = idx;
        }
      }
    }
  });

  for (const cor of map.corridors) {
    for (let r = cor.row; r < cor.row + cor.h; r++) {
      for (let c = cor.col; c < cor.col + cor.w; c++) {
        if (c <= 0 || r <= 0 || c >= map.cols - 1 || r >= map.rows - 1) continue;
        const i = r * map.cols + c;
        floor[i] = 1;
        walkableBase[i] = 1;
      }
    }
  }

  for (const prop of map.props) {
    if (!prop.solid) continue;
    for (let r = prop.row; r < prop.row + prop.h; r++) {
      for (let c = prop.col; c < prop.col + prop.w; c++) {
        if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) continue;
        walkableBase[r * map.cols + c] = 0;
      }
    }
  }

  map.doors.forEach((d, idx) => {
    for (let r = d.row; r < d.row + d.h; r++) {
      for (let c = d.col; c < d.col + d.w; c++) {
        if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) continue;
        doorIdx[r * map.cols + c] = idx;
      }
    }
  });

  return { cols: map.cols, rows: map.rows, floor, walkableBase, roomIdx, doorIdx };
}

export function tileCenter(col: number, row: number): { x: number; y: number } {
  return {
    x: (col + 0.5) * TILE_SIZE,
    y: (row + 0.5) * TILE_SIZE,
  };
}

export function worldToTile(x: number, y: number): { col: number; row: number } {
  return {
    col: Math.floor(x / TILE_SIZE),
    row: Math.floor(y / TILE_SIZE),
  };
}

function doorCovers(d: DoorDef, col: number, row: number): boolean {
  return col >= d.col && col < d.col + d.w && row >= d.row && row < d.row + d.h;
}

/** True if a currently closed blast door covers this tile. Bounds must be checked by the caller. */
function isClosedDoorTile(
  nav: NavGrid,
  map: MapDef,
  col: number,
  row: number,
  closedDoorIds?: ReadonlySet<string>,
): boolean {
  if (!closedDoorIds || closedDoorIds.size === 0) return false;
  if (nav.doorIdx) {
    const di = nav.doorIdx[row * nav.cols + col]!;
    if (di < 0) return false;
    const d = map.doors[di];
    return d !== undefined && closedDoorIds.has(d.id);
  }
  for (const d of map.doors) {
    if (closedDoorIds.has(d.id) && doorCovers(d, col, row)) return true;
  }
  return false;
}

export function isTileWalkable(
  nav: NavGrid,
  map: MapDef,
  col: number,
  row: number,
  closedDoorIds?: ReadonlySet<string>,
): boolean {
  if (col < 0 || row < 0 || col >= nav.cols || row >= nav.rows) return false;
  if (nav.walkableBase[row * nav.cols + col] === 0) return false;
  return !isClosedDoorTile(nav, map, col, row, closedDoorIds);
}

export function isTileOpaque(
  nav: NavGrid,
  map: MapDef,
  col: number,
  row: number,
  closedDoorIds?: ReadonlySet<string>,
): boolean {
  if (col < 0 || row < 0 || col >= nav.cols || row >= nav.rows) return true;
  if (nav.floor[row * nav.cols + col] === 0) return true;
  return isClosedDoorTile(nav, map, col, row, closedDoorIds);
}

export function canStandAt(
  nav: NavGrid,
  map: MapDef,
  x: number,
  y: number,
  closedDoorIds?: ReadonlySet<string>,
  radius = PLAYER_RADIUS,
): boolean {
  const minC = Math.floor((x - radius) / TILE_SIZE);
  const maxC = Math.floor((x + radius) / TILE_SIZE);
  const minR = Math.floor((y - radius) / TILE_SIZE);
  const maxR = Math.floor((y + radius) / TILE_SIZE);
  const r2 = radius * radius;

  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      if (!isTileWalkable(nav, map, c, r, closedDoorIds)) {
        const rx = Math.max(c * TILE_SIZE, Math.min(x, (c + 1) * TILE_SIZE));
        const ry = Math.max(r * TILE_SIZE, Math.min(y, (r + 1) * TILE_SIZE));
        const dx = x - rx;
        const dy = y - ry;
        if (dx * dx + dy * dy < r2) return false;
      }
    }
  }
  return true;
}

/* ------------------------------------------------------------------------------------------------
 * Unstick resolution (BFS on the nav grid)
 * ---------------------------------------------------------------------------------------------- */

type UnstickScratch = {
  stamp: Uint32Array;
  queue: Int32Array;
  depth: Uint16Array;
  gen: number;
};

const unstickScratch = new WeakMap<NavGrid, UnstickScratch>();

function getScratch(nav: NavGrid): UnstickScratch {
  let s = unstickScratch.get(nav);
  if (!s) {
    const total = nav.cols * nav.rows;
    s = { stamp: new Uint32Array(total), queue: new Int32Array(total), depth: new Uint16Array(total), gen: 0 };
    unstickScratch.set(nav, s);
  }
  s.gen++;
  if (s.gen >= 0xffffffff) {
    s.stamp.fill(0);
    s.gen = 1;
  }
  return s;
}

const NEIGHBORS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** Max BFS rings explored before giving up on the "nearby" search and scanning the whole grid. */
const UNSTICK_LOCAL_RINGS = 10;

/**
 * Returns a position where an actor can stand, as close as possible to (x, y).
 *
 * Cheap when the actor is fine (one canStandAt check). When the actor overlaps a wall, a solid prop
 * or a blast door that just slammed shut, it runs a BFS over architectural floor tiles (doors and
 * door frames included, walls excluded, so we never "teleport" through solid walls) and picks the
 * nearest tile whose centre is standable. `preferDx/preferDy` (usually minus the actor's velocity)
 * biases ties towards the side the actor came from, so somebody caught in a door frame is pushed
 * back into the space they were leaving instead of a random side.
 */
export function resolveStuckPosition(
  nav: NavGrid,
  map: MapDef,
  x: number,
  y: number,
  closedDoorIds?: ReadonlySet<string>,
  preferDx = 0,
  preferDy = 0,
): { x: number; y: number } {
  if (canStandAt(nav, map, x, y, closedDoorIds)) return { x, y };

  const cols = nav.cols;
  const rows = nav.rows;
  const startC = Math.min(cols - 1, Math.max(0, Math.floor(x / TILE_SIZE)));
  const startR = Math.min(rows - 1, Math.max(0, Math.floor(y / TILE_SIZE)));

  // 1) Cheap pass: the actor is often just grazing a corner — try snapping inside its own tile.
  const own = tileCenter(startC, startR);
  if (Math.hypot(own.x - x, own.y - y) < TILE_SIZE * 0.75 && canStandAt(nav, map, own.x, own.y, closedDoorIds)) {
    return own;
  }

  const pLen = Math.hypot(preferDx, preferDy);
  const pdx = pLen > 1e-6 ? preferDx / pLen : 0;
  const pdy = pLen > 1e-6 ? preferDy / pLen : 0;

  const s = getScratch(nav);
  const { stamp, queue, depth } = s;
  const gen = s.gen;
  let head = 0;
  let tail = 0;
  const sIdx = startR * cols + startC;
  stamp[sIdx] = gen;
  depth[sIdx] = 0;
  queue[tail++] = sIdx;

  let bestIdx = -1;
  let bestScore = Infinity;
  let bestDepth = -1;

  while (head < tail) {
    const cur = queue[head++]!;
    const d = depth[cur]!;
    // Once a candidate has been found, finish the ring after it (diagonal neighbours can be closer
    // in Euclidean terms) and stop.
    if (bestIdx >= 0 && d > bestDepth + 1) break;
    const cc = cur % cols;
    const cr = (cur - cc) / cols;

    if (cur !== sIdx && isTileWalkable(nav, map, cc, cr, closedDoorIds)) {
      const c = tileCenter(cc, cr);
      if (canStandAt(nav, map, c.x, c.y, closedDoorIds)) {
        const vx = c.x - x;
        const vy = c.y - y;
        const dist = Math.hypot(vx, vy);
        const align = dist > 1e-6 ? (vx * pdx + vy * pdy) / dist : 0;
        // Alignment bonus up to ~0.6 tiles: enough to break ties across a door, never enough to
        // prefer a far tile over a near one.
        const score = dist - align * TILE_SIZE * 0.6;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = cur;
          if (bestDepth < 0) bestDepth = d;
        }
      }
    }

    if (d >= UNSTICK_LOCAL_RINGS) continue;
    for (const [dx, dy] of NEIGHBORS) {
      const nc = cc + dx;
      const nr = cr + dy;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const ni = nr * cols + nc;
      if (stamp[ni] === gen) continue;
      // Expand only through architectural floor (doors are floor) so we never jump across walls.
      // The start tile may itself be void (actor clipped into a wall), so allow leaving it.
      if (nav.floor[ni] === 0) continue;
      // No diagonal hops through a wall corner.
      if (dx !== 0 && dy !== 0 && nav.floor[cr * cols + nc] === 0 && nav.floor[nr * cols + cc] === 0) continue;
      stamp[ni] = gen;
      depth[ni] = d + 1;
      queue[tail++] = ni;
    }
  }

  if (bestIdx >= 0) {
    const bc = bestIdx % cols;
    return tileCenter(bc, (bestIdx - bc) / cols);
  }

  // 2) Pathological fallback (e.g. actor deep inside void): nearest standable tile anywhere.
  let fallback: { x: number; y: number } | null = null;
  let fallbackDist = Infinity;
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      if (!isTileWalkable(nav, map, c, r, closedDoorIds)) continue;
      const p = tileCenter(c, r);
      const dd = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (dd < fallbackDist && canStandAt(nav, map, p.x, p.y, closedDoorIds)) {
        fallbackDist = dd;
        fallback = p;
      }
    }
  }
  return fallback ?? { x, y };
}

/** Moves an operative smoothly with axis-separated wall sliding. */
export function moveWithSlide(
  nav: NavGrid,
  map: MapDef,
  x: number,
  y: number,
  vx: number,
  vy: number,
  dt: number,
  closedDoorIds?: ReadonlySet<string>,
): { x: number; y: number } {
  let nx = x;
  let ny = y;
  // Only pay for the unstick search when the actor is actually overlapping something
  // (typically a blast door that slammed shut on them).
  if (!canStandAt(nav, map, nx, ny, closedDoorIds)) {
    const safe = resolveStuckPosition(nav, map, nx, ny, closedDoorIds, -vx, -vy);
    nx = safe.x;
    ny = safe.y;
  }
  const stepX = vx * dt;
  const stepY = vy * dt;

  if (Math.abs(stepX) > 0.0001) {
    if (canStandAt(nav, map, nx + stepX, ny, closedDoorIds)) {
      nx += stepX;
    } else if (canStandAt(nav, map, nx + stepX * 0.5, ny, closedDoorIds)) {
      nx += stepX * 0.5;
    }
  }
  if (Math.abs(stepY) > 0.0001) {
    if (canStandAt(nav, map, nx, ny + stepY, closedDoorIds)) {
      ny += stepY;
    } else if (canStandAt(nav, map, nx, ny + stepY * 0.5, closedDoorIds)) {
      ny += stepY * 0.5;
    }
  }
  return { x: nx, y: ny };
}

export function getRoomAtWorld(nav: NavGrid, map: MapDef, x: number, y: number): RoomDef | null {
  const { col, row } = worldToTile(x, y);
  if (col < 0 || row < 0 || col >= nav.cols || row >= nav.rows) return null;
  const idx = nav.roomIdx[row * nav.cols + col] ?? -1;
  return idx >= 0 ? (map.rooms[idx] ?? null) : null;
}

export function getSurfaceAtWorld(nav: NavGrid, map: MapDef, x: number, y: number): StepSurface {
  const rm = getRoomAtWorld(nav, map, x, y);
  return rm ? rm.surface : 'step_metal';
}

/** Fast line-of-sight check across opaque wall/door tiles. */
export function hasLineOfSight(
  nav: NavGrid,
  map: MapDef,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  closedDoorIds?: ReadonlySet<string>,
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 2) return true;
  const steps = Math.ceil(dist / (TILE_SIZE * 0.42));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    const c = Math.floor(px / TILE_SIZE);
    const r = Math.floor(py / TILE_SIZE);
    if (isTileOpaque(nav, map, c, r, closedDoorIds)) return false;
  }
  return true;
}

/** Casts a ray up to maxDist and returns the hit point against walls/doors. */
export function castVisionRay(
  nav: NavGrid,
  map: MapDef,
  ox: number,
  oy: number,
  angle: number,
  maxDist: number,
  closedDoorIds?: ReadonlySet<string>,
): { x: number; y: number } {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const stepSize = 6;
  let d = stepSize;
  while (d < maxDist) {
    const px = ox + cos * d;
    const py = oy + sin * d;
    const c = Math.floor(px / TILE_SIZE);
    const r = Math.floor(py / TILE_SIZE);
    if (isTileOpaque(nav, map, c, r, closedDoorIds)) {
      // Binary refine for crisp shadow edge
      let lo = d - stepSize;
      let hi = d;
      for (let k = 0; k < 4; k++) {
        const mid = (lo + hi) * 0.5;
        const mc = Math.floor((ox + cos * mid) / TILE_SIZE);
        const mr = Math.floor((oy + sin * mid) / TILE_SIZE);
        if (isTileOpaque(nav, map, mc, mr, closedDoorIds)) hi = mid;
        else lo = mid;
      }
      const edgePush = Math.min(maxDist, hi + 4);
      return { x: ox + cos * edgePush, y: oy + sin * edgePush };
    }
    d += stepSize;
  }
  return { x: ox + cos * maxDist, y: oy + sin * maxDist };
}
