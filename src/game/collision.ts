import { PLAYER_RADIUS, TILE_SIZE } from '../config';
import type { MapDef, RoomDef, StepSurface } from '../content/maps/types';

export type NavGrid = {
  cols: number;
  rows: number;
  /** True if tile is architectural floor (room or corridor). */
  floor: Uint8Array;
  /** True if tile is walkable when no dynamic doors are closed (floor && !solidProp). */
  walkableBase: Uint8Array;
  /** Index into map.rooms, or -1 if corridor / void. */
  roomIdx: Int16Array;
};

function insideChamferedRoom(r: RoomDef, col: number, row: number): boolean {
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

  return { cols: map.cols, rows: map.rows, floor, walkableBase, roomIdx };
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

export function isTileWalkable(
  nav: NavGrid,
  map: MapDef,
  col: number,
  row: number,
  closedDoorIds?: ReadonlySet<string>,
): boolean {
  if (col < 0 || row < 0 || col >= nav.cols || row >= nav.rows) return false;
  if (nav.walkableBase[row * nav.cols + col] === 0) return false;
  if (closedDoorIds && closedDoorIds.size > 0) {
    for (const d of map.doors) {
      if (!closedDoorIds.has(d.id)) continue;
      if (col >= d.col && col < d.col + d.w && row >= d.row && row < d.row + d.h) {
        return false;
      }
    }
  }
  return true;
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
  if (closedDoorIds && closedDoorIds.size > 0) {
    for (const d of map.doors) {
      if (!closedDoorIds.has(d.id)) continue;
      if (col >= d.col && col < d.col + d.w && row >= d.row && row < d.row + d.h) {
        return true;
      }
    }
  }
  return false;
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

  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      if (!isTileWalkable(nav, map, c, r, closedDoorIds)) {
        const rx = Math.max(c * TILE_SIZE, Math.min(x, (c + 1) * TILE_SIZE));
        const ry = Math.max(r * TILE_SIZE, Math.min(y, (r + 1) * TILE_SIZE));
        const dx = x - rx;
        const dy = y - ry;
        if (dx * dx + dy * dy < radius * radius) return false;
      }
    }
  }
  return true;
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
