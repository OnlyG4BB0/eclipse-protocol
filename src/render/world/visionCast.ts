import { TILE_SIZE } from '../../config';
import type { MapDef } from '../../content/maps/types';
import type { NavGrid } from '../../game/collision';

/** How far (px) a ray is pushed into the wall it hits, so wall edges read as lit. */
export const VISION_EDGE_PUSH = 4;
/**
 * Height (px) of the vertical 2.5D wall face drawn above a floor tile. Rays that hit a wall
 * while travelling north continue up to this many pixels so the face you are looking at is
 * lit instead of being swallowed by the fog.
 */
export const VISION_WALL_FACE_PX = 44;

/**
 * Allocation-free grid DDA ray caster for the fog of war.
 *
 * Opacity rules match `isTileOpaque` in game/collision (out of bounds, non-floor tiles and
 * closed doors), but closed doors are baked once into a per-tile mask instead of being
 * searched for every sample, and every ray walks exactly the tiles it crosses.
 */
export class VisionCaster {
  private readonly cols: number;
  private readonly rows: number;
  private readonly floor: Uint8Array;
  private readonly doorMask: Uint8Array;
  private readonly map: MapDef;
  /** 1 if the last `castOne` stopped on a wall / door, 0 if it reached `maxDist`. */
  lastHit = 0;

  constructor(nav: NavGrid, map: MapDef) {
    this.cols = nav.cols;
    this.rows = nav.rows;
    this.floor = nav.floor;
    this.map = map;
    this.doorMask = new Uint8Array(nav.cols * nav.rows);
  }

  /** Rebuilds the closed-door tile mask (call only when the set of closed doors changes). */
  setClosedDoors(closed: ReadonlySet<string>): void {
    this.doorMask.fill(0);
    if (closed.size === 0) return;
    const cols = this.cols;
    for (const d of this.map.doors) {
      if (!closed.has(d.id)) continue;
      const r1 = Math.min(this.rows, d.row + d.h);
      const c1 = Math.min(cols, d.col + d.w);
      for (let r = Math.max(0, d.row); r < r1; r++) {
        for (let c = Math.max(0, d.col); c < c1; c++) this.doorMask[r * cols + c] = 1;
      }
    }
  }

  isOpaque(col: number, row: number): boolean {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return true;
    const i = row * this.cols + col;
    return this.floor[i] === 0 || this.doorMask[i] === 1;
  }

  /**
   * Casts one ray from (ox, oy) along the unit direction (dx, dy).
   * Returns the lit distance (<= maxDist) and sets `lastHit`.
   */
  castOne(ox: number, oy: number, dx: number, dy: number, maxDist: number): number {
    const T = TILE_SIZE;
    let col = Math.floor(ox / T);
    let row = Math.floor(oy / T);
    const stepC = dx > 0 ? 1 : -1;
    const stepR = dy > 0 ? 1 : -1;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    const tDeltaX = adx > 1e-9 ? T / adx : Number.POSITIVE_INFINITY;
    const tDeltaY = ady > 1e-9 ? T / ady : Number.POSITIVE_INFINITY;
    let tMaxX = adx > 1e-9 ? (dx > 0 ? (col + 1) * T - ox : ox - col * T) / adx : Number.POSITIVE_INFINITY;
    let tMaxY = ady > 1e-9 ? (dy > 0 ? (row + 1) * T - oy : oy - row * T) / ady : Number.POSITIVE_INFINITY;

    this.lastHit = 0;
    // Hard cap on iterations protects against NaN input.
    for (let guard = 0; guard < 4096; guard++) {
      let t: number;
      let viaRow = false;
      if (tMaxX < tMaxY) {
        t = tMaxX;
        tMaxX += tDeltaX;
        col += stepC;
      } else {
        t = tMaxY;
        tMaxY += tDeltaY;
        row += stepR;
        viaRow = true;
      }
      if (!(t < maxDist)) return maxDist;
      if (!this.isOpaque(col, row)) continue;

      let lit = t + VISION_EDGE_PUSH;
      if (viaRow && stepR < 0) {
        // Entered the wall through its south side while looking north: reveal the
        // vertical wall face, but never past the opaque block (no peeking into rooms behind).
        let k = 1;
        while (k < 3 && this.isOpaque(col, row - k)) k++;
        const vertical = Math.min(VISION_WALL_FACE_PX, k * T - 2);
        lit = t + Math.min(vertical / Math.max(ady, 1e-3), T * 2.5);
      }
      if (lit >= maxDist) return maxDist;
      this.lastHit = 1;
      return lit;
    }
    return maxDist;
  }
}
